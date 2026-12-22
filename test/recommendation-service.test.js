const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

const {
  createRecommendationService,
} = require('../services/recommendation-service');
const { TransactionAbort } = require('../db/transaction');
const { asMockDb, createMockLogger, createMockPool } = require('./helpers');

describe('recommendation-service', () => {
  function setupAdd(rowCount) {
    const client = {
      query: mock.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [], rowCount: 0 };
        }

        if (sql.includes('INSERT INTO recommendations')) {
          return { rows: [], rowCount };
        }

        if (sql.includes('SELECT u.username')) {
          return { rows: [{ username: 'alice' }], rowCount: 1 };
        }

        throw new Error(`Unexpected query: ${sql}`);
      }),
      release: mock.fn(),
    };
    const pool = asMockDb({
      query: mock.fn(async (sql) => {
        if (sql.includes('SELECT CASE')) {
          return { rows: [{ has_access: true }], rowCount: 1 };
        }

        if (sql.includes('SELECT locked FROM recommendation_settings')) {
          return { rows: [], rowCount: 0 };
        }

        throw new Error(`Unexpected raw query: ${sql}`);
      }),
      connect: mock.fn(async () => client),
    });

    const service = createRecommendationService({
      db: pool,
      logger: createMockLogger(),
      crypto: { randomBytes: () => Buffer.from('123456789012') },
      upsertAlbumRecord: mock.fn(async () => 'album-1'),
    });

    const add = () =>
      service.addRecommendation(
        2024,
        { artist: "Paysage d'Hiver", album: 'Winterkaelte' },
        'Essential',
        { _id: 'user-1', username: 'bob' }
      );
    return { add, client };
  }

  it('addRecommendation returns the upserted album ID after a successful insert', async () => {
    const { add, client } = setupAdd(1);
    const result = await add();
    assert.strictEqual(result.album_id, 'album-1');
    assert.strictEqual(result.recommended_by, 'bob');
    assert.ok(
      !client.query.mock.calls.some(({ arguments: [sql] }) =>
        sql.includes('SELECT u.username')
      )
    );
  });

  it('addRecommendation should use conflict-aware insert and report existing recommender', async () => {
    const { add, client } = setupAdd(0);
    await assert.rejects(add, (err) => {
      assert.ok(err instanceof TransactionAbort);
      assert.strictEqual(err.statusCode, 409);
      assert.strictEqual(err.body.recommended_by, 'alice');
      return true;
    });

    const insertCall = client.query.mock.calls.find((call) =>
      call.arguments[0].includes('INSERT INTO recommendations')
    );
    assert.ok(
      insertCall.arguments[0].includes(
        'ON CONFLICT (year, album_id) DO NOTHING'
      )
    );
  });

  it('removeRecommendation reports a missing recommendation after deletion', async () => {
    const db = createMockPool([
      { rows: [], rowCount: 1 },
      { rows: [], rowCount: 0 },
    ]);
    const service = createRecommendationService({ db });
    const remove = () => service.removeRecommendation(2024, 'album-1');
    assert.strictEqual(await remove(), true);
    await assert.rejects(remove, {
      statusCode: 404,
      body: { error: 'Recommendation not found' },
    });
  });

  it('editReasoning returns the trimmed note without an ownership lookup on success', async () => {
    const db = createMockPool([{ rows: [], rowCount: 1 }]);
    const service = createRecommendationService({ db });
    const note = await service.editReasoning(
      2024,
      'album-1',
      '  Revised  ',
      'owner'
    );
    assert.strictEqual(note, 'Revised');
    assert.strictEqual(db.raw.mock.callCount(), 1);
    assert.deepStrictEqual(db.raw.mock.calls[0].arguments[1], [
      'Revised',
      2024,
      'album-1',
      'owner',
    ]);
  });

  for (const [rows, status, message] of [
    [[], 404, 'Recommendation not found'],
    [
      [{ recommended_by: 'other' }],
      403,
      'Only the original recommender can edit reasoning',
    ],
  ]) {
    it(`editReasoning returns ${status} after a failed update and ownership lookup`, async () => {
      const db = createMockPool([
        { rows: [], rowCount: 0 },
        { rows, rowCount: rows.length },
      ]);
      const service = createRecommendationService({ db });
      await assert.rejects(
        service.editReasoning(2024, 'album-1', 'Revised', 'user-1'),
        (err) => {
          assert.ok(err instanceof TransactionAbort);
          assert.strictEqual(err.statusCode, status);
          assert.strictEqual(err.body.error, message);
          return true;
        }
      );
      const [sql, params] = db.raw.mock.calls[1].arguments;
      assert.match(sql, /SELECT recommended_by FROM recommendations/);
      assert.deepStrictEqual(params, [2024, 'album-1']);
    });
  }
});
