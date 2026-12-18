const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const {
  findOrInsertAutoGroup,
} = require('../../db/repositories/auto-list-groups');
const { reorderItems } = require('../../services/list/write/reorder-items');
const { TransactionAbort } = require('../../db/transaction');
const { transferItems } = require('../../services/list/transfer');
const {
  registerListMutationPublisher,
} = require('../../services/list/transaction');
const { createAlbumService } = require('../../services/album-service');
const { createListFetchers } = require('../../services/list/fetchers');
const { createMockLogger } = require('../helpers');

async function withLibrary(run) {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const user = randomUUID(),
    source = randomUUID(),
    target = randomUUID();
  const ids = Array.from({ length: 50 }, () => randomUUID());
  const queries = [];
  const query = (sql, params) => {
    queries.push(sql);
    return client.query(sql, params);
  };
  const db = {
    raw: query,
    withTransaction: async (fn) => {
      await client.query('SAVEPOINT action');
      try {
        const result = await fn({ query });
        await client.query('RELEASE SAVEPOINT action');
        return result;
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT action');
        throw error;
      }
    },
  };
  try {
    await client.query('BEGIN');
    await client.query(
      "INSERT INTO users(_id,email,username,hash) VALUES ($1,$1,$1,'test')",
      [user]
    );
    const group = await findOrInsertAutoGroup(client, randomUUID(), user, 2026);
    await client.query(
      `INSERT INTO lists(_id,user_id,name,group_id,year,sort_order) VALUES
      ($1,$3,'source',$4,2026,1),($2,$3,'target',$4,2026,2)`,
      [source, target, user, group]
    );
    await client.query(
      `INSERT INTO albums(album_id,artist,album,country,genre_2,summary,tracks)
      SELECT id,$2,id,'Norway','Folk','prior','[]'::jsonb FROM unnest($1::text[]) id`,
      [ids, user]
    );
    await client.query(
      `INSERT INTO list_items(_id,album_id,list_id,position,comments,primary_track,is_disqualified)
      SELECT id,id,$2,n,'private','song',true FROM unnest($1::text[]) WITH ORDINALITY t(id,n)`,
      [ids, source]
    );
    await run({ client, db, queries, user, source, target, ids });
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}

test('incremental adds return only the new canonical item and title duplicates do not change the revision', async () => {
  const { createAlbumCanonical } = require('../../services/album-canonical');
  const { createListService } = require('../../services/list-service');
  await withLibrary(async ({ db, user, source, ids }) => {
    const canonical = createAlbumCanonical({ db });
    const noop = () => {};
    const list = createListService({
      db,
      logger: createMockLogger(),
      crypto: require('node:crypto'),
      validateYear: noop,
      getPointsForPosition: noop,
      helpers: {
        upsertAlbumRecord: canonical.upsertCanonical,
        batchUpsertAlbumRecords: canonical.batchUpsertCanonical,
        findOrCreateYearGroup: noop,
        findOrCreateUncategorizedGroup: noop,
        deleteGroupIfEmptyAutoGroup: noop,
      },
    });
    const added = await list.incrementalUpdate(source, user, {
      added: [
        {
          artist: user,
          album: 'New',
          country: 'Sweden',
          album_id: randomUUID(),
        },
      ],
      returnItems: true,
    });
    const full = await list.getListById(source, user);
    assert.deepEqual(added.savedItems, [full.items.at(-1)]);
    assert.equal(full.items.length, 51);
    const result = await list.incrementalUpdate(source, user, {
      matchTitle: true,
      added: [
        {
          artist: user.toUpperCase(),
          album: ids[0].toUpperCase(),
          album_id: randomUUID(),
        },
      ],
    });
    assert.equal(result.duplicateAlbums[0].album_id, ids[0]);
    assert.equal(result.list.revision, added.list.revision);
    assert.equal(result.changeCount, 0);
  });
});

test('50 metadata edits use one write and one recipient snapshot, including repeated IDs and nulls', async () => {
  await withLibrary(async ({ client, db, queries, user, ids }) => {
    const events = [];
    const service = createAlbumService({
      db,
      logger: createMockLogger(),
      broadcast: {
        albumMetadataUpdated: (...args) => events.push(args),
      },
    });
    const updated = await service.batchUpdate(
      ids.map((albumId) => ({ albumId, country: 'SE' })),
      user
    );
    assert.equal(updated, 50);
    assert.equal(queries.length, 2);
    assert.equal(events.length, 50);
    assert.ok(
      events.every(
        ([owner, , patch, version]) =>
          owner === user && patch.country === 'Sweden' && version
      )
    );
    queries.length = 0;
    const albumId = ids[0];
    const count = await service.batchUpdate(
      [
        { albumId, country: null, genre_1: 'Rock', summary: 'first' },
        { albumId, summary_source: 'source', genre_1: null },
        { albumId, summary: '', genre_1: 'Jazz' },
        { albumId: randomUUID(), country: 'SE' },
      ],
      user
    );
    assert.equal(count, 3);
    assert.equal(queries.length, 3);
    const { rows } = await client.query(
      'SELECT country,genre_1,genre_2,summary,summary_source FROM albums WHERE album_id=$1',
      [albumId]
    );
    assert.deepEqual(rows, [
      {
        country: null,
        genre_1: 'Jazz',
        genre_2: 'Folk',
        summary: 'first',
        summary_source: 'source',
      },
    ]);
    assert.deepEqual(events.at(-1)[2], {
      country: null,
      summary: 'first',
      summary_source: 'source',
    });
    await assert.rejects(
      service.batchUpdate(
        [
          { albumId, country: 'DE' },
          { albumId, artist: ' ' },
        ],
        user
      ),
      { statusCode: 400 }
    );
    assert.equal(queries.length, 3);
  });
});

test('transfers preserve owner, ordering, private fields, revision and year locks, and roll back on failure', async () => {
  await withLibrary(
    async ({ client, db, queries, user, ids, source, target }) => {
      const events = [];
      registerListMutationPublisher(db, (event) => events.push(event));
      const fetchers = createListFetchers({
        db,
        fetchRecommendationMaps: async () => new Map(),
        findListById: () => {},
        getPointsForPosition: () => 1,
      });
      const read = (id, profile = 'full', owner = user) =>
        fetchers.getListByIdWithItems(id, owner, { profile });
      const original = await read(source);
      const revision = original.list.revision;
      const request = {
        sourceRevision: revision,
        targetListId: target,
        itemIds: [ids[2], ids[0]],
        mode: 'move',
      };
      const move = (options = {}, owner = user) =>
        transferItems(db, owner, source, { ...request, ...options });
      const { mergeListDetails } =
        await import('../../src/js/modules/app-list-load-helpers.js');
      const core = await read(source, 'core');
      assert.deepEqual(
        mergeListDetails(core.items, revision, {
          revision,
          items: (await read(source, 'details')).items,
        }),
        original.items
      );
      assert.equal(await read(source, 'details', randomUUID()), null);
      assert.deepEqual((await read(target, 'ranks')).items, []);
      await assert.rejects(move({}, randomUUID()), { statusCode: 404 });
      await assert.rejects(move({ sourceRevision: undefined }), {
        statusCode: 428,
      });
      await assert.rejects(move({ sourceRevision: '0' }), { statusCode: 412 });
      await assert.rejects(move({ targetRevision: '999' }), {
        statusCode: 412,
      });
      await assert.rejects(move({ itemIds: [randomUUID()] }), {
        statusCode: 409,
      });
      await client.query(
        'CREATE TEMP TABLE master_lists(year int,locked boolean); INSERT INTO master_lists VALUES(2026,true)'
      );
      await client.query('UPDATE lists SET is_main=true WHERE _id=$1', [
        target,
      ]);
      await assert.rejects(move(), { statusCode: 403 });
      await client.query('UPDATE master_lists SET locked=false');
      const failedDb = {
        ...db,
        withTransaction: (fn) =>
          db.withTransaction(async (tx) => {
            await fn(tx);
            throw new Error('commit failed');
          }),
      };
      registerListMutationPublisher(failedDb, (event) => events.push(event));
      await assert.rejects(
        transferItems(failedDb, user, source, request),
        /commit failed/
      );
      assert.equal((await read(target)).items.length, 0);
      assert.equal(events.length, 0);
      const copy = await move({ mode: 'copy', itemIds: [ids[0]] });
      assert.equal((await read(source)).list.revision, revision);
      assert.notEqual(copy.inserted[0]._id, ids[0]);
      queries.length = 0;
      const moved = await move({ targetRevision: copy.revisions[target] });
      assert.ok(queries.length <= 12);
      assert.deepEqual(
        moved.inserted.map((i) => i.sourceItemId),
        [ids[2]]
      );
      const dest = await read(target);
      assert.deepEqual(
        dest.items.map((item) => item.album_id),
        [ids[0], ids[2]]
      );
      assert.equal(dest.items[1].primary_track, 'song');
      assert.equal(dest.items[1].comments, 'private');
      assert.equal(dest.items[1].is_disqualified, true);
      assert.equal(dest.list.revision, moved.revisions[target]);
      assert.deepEqual(
        (await read(source, 'ranks')).items.map((i) => i.album_id),
        ids.filter((id) => id !== ids[2])
      );
      assert.deepEqual(events.at(-1).years, [2026]);
      assert.equal(events.at(-1).changes.length, 2);
      await assert.rejects(move(), { statusCode: 412 });
    }
  );
});

test('auto-group conflicts reuse the id; reorders only version moved items', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const user = randomUUID();
  const listId = randomUUID();
  const albums = Array.from({ length: 3 }, () => randomUUID());
  try {
    await client.query('BEGIN');
    await client.query(
      "INSERT INTO users (_id, email, username, hash) VALUES ($1,$2,$1,'synthetic')",
      [user, `${user}@example.test`]
    );
    const tuple = async (id) =>
      (
        await client.query('SELECT ctid::text FROM list_groups WHERE id=$1', [
          id,
        ])
      ).rows[0].ctid;
    for (const year of [null, 2026]) {
      const get = () => findOrInsertAutoGroup(client, randomUUID(), user, year);
      const id = await get();
      const before = await tuple(id);
      assert.equal(await get(), id);
      assert.equal(await tuple(id), before);
    }
    await client.query(
      "INSERT INTO lists (_id,user_id,name,sort_order,group_id) SELECT $1,$2,'Order',0,id FROM list_groups WHERE user_id=$2 AND year=2026",
      [listId, user]
    );
    for (const [i, album] of albums.entries()) {
      await client.query(
        'INSERT INTO albums(album_id,artist,album) VALUES ($1,$1,$1)',
        [album]
      );
      await client.query(
        'INSERT INTO list_items(_id,list_id,album_id,position) VALUES ($1,$2,$1,$3)',
        [album, listId, i + 1]
      );
    }
    const readList = async () =>
      (
        await client.query('SELECT _id,revision FROM lists WHERE _id=$1', [
          listId,
        ])
      ).rows[0];
    const reorder = (order, rev) =>
      reorderItems(
        {
          db: { withTransaction: (fn) => fn(client) },
          TransactionAbort,
          findListByIdOrThrow: readList,
        },
        listId,
        user,
        order,
        rev
      );
    const unchangedTuple = async () =>
      (
        await client.query('SELECT ctid::text FROM list_items WHERE _id=$1', [
          albums[2],
        ])
      ).rows[0].ctid;
    const before = await unchangedTuple();
    const original = (await readList()).revision;
    const swapped = [albums[1], albums[0], albums[2]];
    const moved = await reorder(swapped, original);
    assert.equal(BigInt(moved.list.revision) - BigInt(original), 2n);
    const replay = await reorder(swapped, moved.list.revision);
    assert.equal(replay.list.revision, moved.list.revision);
    assert.equal(replay.itemCount, albums.length);
    assert.equal(await unchangedTuple(), before);
    await assert.rejects(reorder(albums, original), { statusCode: 412 });
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  }
});
