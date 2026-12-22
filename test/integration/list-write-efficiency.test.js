const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const {
  createListItemsRepository,
} = require('../../db/repositories/list-items-repository');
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
      [source, target, user, group.groupInternalId]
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

test('track edits lock once, preserve slot swaps and clear only the requested picks', async () => {
  await withLibrary(async ({ db, ids, queries, client }) => {
    const items = createListItemsRepository({ db });
    const [id] = ids;
    assert.deepEqual(await items.setTrackPick(id, 'second', 2), {
      primary: 'song',
      secondary: 'second',
    });
    assert.deepEqual(await items.setTrackPick(id, 'second', 1), {
      primary: 'second',
      secondary: 'song',
    });
    assert.deepEqual(await items.removeTrackPick(id, 'second'), {
      primary: null,
      secondary: 'song',
    });
    assert.deepEqual(await items.removeTrackPick(id), {
      primary: null,
      secondary: null,
    });
    assert.equal(await items.removeTrackPick(randomUUID()), null);
    assert.equal(await items.setTrackPick(randomUUID(), 'missing', 1), null);
    assert.equal(queries.length, 10);
    assert.equal(queries.filter((sql) => sql.includes('FOR UPDATE')).length, 6);
    assert.deepEqual(await items.setTrackPick(id, 'fresh', 1, client), {
      primary: 'fresh',
      secondary: null,
    });
    assert.deepEqual(await items.removeTrackPick(id, 'other', client), {
      primary: 'fresh',
      secondary: null,
    });
    assert.equal(queries.length, 10);
  });
});

test('prepared saved-item reads stay scoped to their owner and separate from exports', async () => {
  await withLibrary(async ({ client, db, user, ids, source }) => {
    const fetchers = createListFetchers({
      db,
      fetchRecommendationMaps: async () => new Map(),
      findListById: () => {},
      getPointsForPosition: () => 1,
    });
    await client.query('UPDATE albums SET cover_image=$2 WHERE album_id=$1', [
      ids[0],
      Buffer.from('image'),
    ]);
    const read = (owner, index, options = {}) =>
      fetchers.getListByIdWithItems(source, owner, {
        client,
        itemIds: [ids[index]],
        ...options,
      });
    for (let i = 0; i < 8; i++) {
      const { items } = await read(user, i);
      assert.deepEqual(
        items.map((item) => item._id),
        [ids[i]]
      );
      assert.ok(!Object.hasOwn(items[0], 'cover_image'));
    }
    assert.equal(await read(randomUUID(), 0), null);
    const exported = await read(user, 0, { isExport: true });
    assert.equal(
      exported.items[0].cover_image,
      Buffer.from('image').toString('base64')
    );
    assert.equal(exported.items[0].rank, 1);
    const { rows } = await client.query(
      "SELECT generic_plans + custom_plans AS uses FROM pg_prepared_statements WHERE name='list-saved-item-full'"
    );
    assert.equal(Number(rows[0].uses), 9);
  });
});

test('incremental adds return only the new canonical item and title duplicates do not change the revision', async () => {
  const { createAlbumCanonical } = require('../../services/album-canonical');
  const { createListService } = require('../../services/list-service');
  await withLibrary(async ({ client, db, user, source, ids, queries }) => {
    const canonical = createAlbumCanonical({ db });
    const noop = () => {};
    const events = [],
      jobs = [];
    registerListMutationPublisher(db, (event) => events.push(event));
    const list = createListService({
      db,
      logger: createMockLogger(),
      crypto: require('node:crypto'),
      validateYear: noop,
      getPointsForPosition: noop,
      helpers: {
        triggerAlbumBackgroundFetches: (items) => jobs.push(...items),
        upsertAlbumRecord: canonical.upsertCanonical,
        batchUpsertAlbumRecords: canonical.batchUpsertCanonical,
        findOrCreateYearGroup: noop,
        findOrCreateUncategorizedGroup: noop,
        deleteGroupIfEmptyAutoGroup: noop,
      },
    });
    const current = async () =>
      (await client.query('SELECT revision FROM lists WHERE _id=$1', [source]))
        .rows[0].revision;
    const added = await list.incrementalUpdate(source, user, {
      expectedRevision: await current(),
      added: [
        {
          artist: user,
          album: 'New',
          country: 'Sweden',
          position: 51,
          album_id: randomUUID(),
        },
      ],
      returnItems: true,
    });
    assert.ok(queries.some((q) => q.name === 'list-saved-item-full'));
    assert.ok(
      !queries.some((q) =>
        /MAX\(position\)|SELECT revision FROM lists/.test(q.text || q)
      )
    );
    assert.equal(added.list.revision, await current());
    assert.equal(events.length, 1);
    assert.equal(jobs.length, 1);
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
    const expectedRevision = added.list.revision;
    const same = { artist: user, album: ids[0], album_id: ids[0] };
    for (const patch of [
      {},
      { removed: ['missing'] },
      { added: [same] },
      { updated: [{ album_id: ids[0], position: 1 }] },
    ]) {
      const unchanged = await list.incrementalUpdate(source, user, {
        ...patch,
        expectedRevision,
      });
      assert.equal(unchanged.changeCount, 0);
      assert.equal(await current(), expectedRevision);
    }
    await list.reorderItems(
      source,
      user,
      full.items.map((row) => row.album_id),
      expectedRevision
    );
    assert.equal(events.length, 1);
    assert.equal(jobs.length, 1);
    await list.incrementalUpdate(source, user, {
      added: [{ ...same, country: 'Sweden' }],
      expectedRevision,
    });
    assert.equal(await current(), expectedRevision);
    assert.deepEqual(events.at(-1).albumIds, [ids[0]]);
    assert.equal(jobs.length, 2);
    queries.length = 0;
    const both = await list.updateItemComments(
      source,
      user,
      ids[0],
      { comments: ' after ', comments_2: 'second' },
      expectedRevision
    );
    assert.equal(
      queries.filter((q) => q.includes('UPDATE list_items')).length,
      1
    );
    assert.equal(both.revision, await current());
    assert.equal(events.at(-1).changes[0].kind, 'private');
    await assert.rejects(
      list.updateItemComments(
        source,
        user,
        ids[0],
        { comments: 'stale' },
        expectedRevision
      ),
      { statusCode: 412 }
    );
    await assert.rejects(
      list.updateItemComments(
        source,
        user,
        ids[0],
        { comments: 7 },
        both.revision
      ),
      { statusCode: 400 }
    );
    await assert.rejects(
      list.updateItemComments(
        source,
        randomUUID(),
        ids[0],
        { comments: 'x' },
        both.revision
      ),
      { statusCode: 404 }
    );
    await list.updateItemComments(
      source,
      user,
      ids[0],
      { comments_2: null },
      both.revision
    );
    const item = await client.query(
      'SELECT comments,comments_2 FROM list_items WHERE _id=$1',
      [ids[0]]
    );
    assert.deepEqual(item.rows, [{ comments: 'after', comments_2: null }]);
  });
});

test('direct summary, merge and taxonomy changes evict cached lists and publish only current, public album fields', async () => {
  const { createHelpers } = require('../../routes/api/_helpers');
  await withLibrary(async ({ db, user, source, ids, queries }) => {
    const logger = createMockLogger();
    const invalidated = [];
    const coverCache = { invalidateAlbum: (id) => invalidated.push(id) };
    const cached = new Set(),
      events = [],
      taxonomy = [];
    const key = `GET:/api/lists/${source}:${user}`;
    let passes = 0;
    const responseCache = {
      invalidateMatching: (fn) => {
        passes++;
        for (const entry of cached) if (fn(entry)) cached.delete(entry);
      },
    };
    const { upsertAlbumRecord } = createHelpers({
      db,
      logger,
      coverCache,
      crypto: require('node:crypto'),
      app: { locals: {} },
    });
    const service = createAlbumService({
      db,
      logger,
      upsertAlbumRecord,
      coverCache,
      responseCache,
      broadcast: {
        albumMetadataUpdated: (...args) => events.push(args),
        albumTaxonomyUpdated: (...args) => taxonomy.push(args),
      },
    });
    const id = ids[0];
    cached.add(key);
    await service.updateSummary(id, 'new', 'manual');
    assert.equal(cached.size, 0);
    assert.deepEqual(events[0].slice(0, 3), [
      user,
      id,
      { summary: 'new', summary_source: 'manual' },
    ]);
    cached.add(key);
    const merge = {
      album_id: id,
      artist: user,
      album: id,
      tracks: [{ name: 'Intro' }],
    };
    assert.equal(await service.mergeMetadata(merge, user), id);
    assert.equal(cached.size, 0);
    assert.deepEqual(events[1][2], { tracks: merge.tracks });
    await service.mergeMetadata(merge, user);
    await service.updateSummary(id, 'new', 'manual');
    assert.equal(events.length, 2);
    queries.length = 0;
    cached.add(key);
    await service.updateGenres(id, { genre_1: 'Jazz' }, user);
    assert.equal(cached.size, 0);
    assert.equal(passes, 3);
    assert.equal(
      queries.filter((q) => q.includes('SELECT DISTINCT l.user_id')).length,
      1
    );
    assert.equal(taxonomy[0][3].genre_1, 'Jazz');
    assert.ok(taxonomy[0][3].metadataVersion);
    assert.ok(BigInt(taxonomy[0][3].metadataVersion) > BigInt(events[1][3]));
    assert.equal(queries.filter((q) => q.includes('FOR UPDATE')).length, 1);
    assert.ok(!JSON.stringify(taxonomy[0][3]).includes('updated_by'));
    const image = await require('sharp')({
      create: { width: 1, height: 1, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    await service.mergeMetadata(
      { ...merge, cover_image: image.toString('base64') },
      user
    );
    assert.deepEqual(invalidated, [id]);
    assert.equal(events[2][2].cover_image_format, 'JPEG');
    assert.match(events[2][2].cover_thumb_url, /size=thumb&v=\d+$/);
    assert.ok(!('cover_image' in events[2][2]));
    await assert.rejects(
      service.mergeMetadata({ ...merge, cover_image: 'invalid' }, user),
      { statusCode: 400 }
    );
    assert.equal(events.length, 3);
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
        'CREATE TEMP TABLE master_lists(year int,locked boolean,lock_at timestamptz); INSERT INTO master_lists VALUES(2026,true,NULL)'
      );
      await client.query('UPDATE lists SET is_main=true WHERE _id=$1', [
        target,
      ]);
      const beforeLock = await read(target);
      for (const mode of ['move', 'copy']) {
        await assert.rejects(move({ mode }), { statusCode: 403 });
        await assert.rejects(
          move({ mode, targetRevision: beforeLock.list.revision }),
          { statusCode: 403 }
        );
      }
      assert.deepEqual(await read(source), original);
      assert.deepEqual(await read(target), beforeLock);
      assert.equal(events.length, 0);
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
      const group = await get();
      const id = group.groupInternalId;
      assert.equal(typeof group.groupExternalId, 'string');
      const before = await tuple(id);
      assert.deepEqual(await get(), group);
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
