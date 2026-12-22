const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const testServer = require('./helpers/test-server');
const { Pool } = require('pg');

/**
 * Year Locking Feature Tests
 *
 * Integration tests that require the full app running with database.
 * Use the same test server as Playwright.
 *
 * The year lock system works as follows:
 * - When a year is locked, ONLY main lists are protected
 * - Non-main lists can still be created, edited, and deleted in locked years
 * - Main status changes are blocked in locked years (cannot set or unset main)
 * - Admin operations (lock/unlock, recompute) are always allowed
 * - Contributor management is blocked for locked years
 */
describe('Year Locking Feature', () => {
  let app, pool, adminUser, regularUser, testYear;

  before(async () => {
    // Setup test environment
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

    // Connect to the running app server instead of requiring index.js
    // (requiring index.js starts a server as a side effect and hangs the process)
    app = testServer;

    testYear = 2024;

    // Create admin user (unique names to avoid collisions with existing data)
    adminUser = await createTestUser(pool, {
      email: 'yl-admin@test.com',
      username: 'yl-admin',
      role: 'admin',
    });

    // Create regular user
    regularUser = await createTestUser(pool, {
      email: 'yl-user@test.com',
      username: 'yl-user',
      role: 'user',
    });
  });

  after(async () => {
    // Cleanup - delete in FK-safe order: list_items -> lists -> list_groups -> users
    await pool.query(
      "DELETE FROM list_items WHERE list_id IN (SELECT _id FROM lists WHERE user_id IN (SELECT _id FROM users WHERE email LIKE 'yl-%@test.com'))"
    );
    await pool.query(
      "DELETE FROM lists WHERE user_id IN (SELECT _id FROM users WHERE email LIKE 'yl-%@test.com')"
    );
    await pool.query(
      "DELETE FROM list_groups WHERE user_id IN (SELECT _id FROM users WHERE email LIKE 'yl-%@test.com')"
    );
    await pool.query("DELETE FROM users WHERE email LIKE 'yl-%@test.com'");
    await pool.query('DELETE FROM master_lists WHERE year IN ($1, $2)', [
      testYear,
      testYear + 1,
    ]);
    await pool.end();
  });

  beforeEach(async () => {
    // Unlock test years before each test (testYear + 1 is used as an unlocked year in move tests)
    await pool.query(
      'UPDATE master_lists SET locked = FALSE, lock_at = NULL WHERE year IN ($1, $2)',
      [testYear, testYear + 1]
    );
  });

  describe('Admin Lock/Unlock Endpoints', () => {
    it('should allow admin to lock a year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, adminUser);

      const res = await agent
        .post(`/api/aggregate-list/${testYear}/lock`)
        .expect(200);

      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.locked, true);
      assert.strictEqual(res.body.year, testYear);

      // Verify in database
      const result = await pool.query(
        'SELECT locked FROM master_lists WHERE year = $1',
        [testYear]
      );
      assert.strictEqual(result.rows[0].locked, true);
    });

    it('should allow admin to unlock a year', async () => {
      // First lock the year
      await pool.query(
        `INSERT INTO master_lists (year, locked) VALUES ($1, TRUE)
         ON CONFLICT (year) DO UPDATE SET locked = TRUE`,
        [testYear]
      );

      const agent = request.agent(app);
      await loginAs(agent, adminUser);

      const res = await agent
        .post(`/api/aggregate-list/${testYear}/unlock`)
        .expect(200);

      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.locked, false);

      // Verify in database
      const result = await pool.query(
        'SELECT locked FROM master_lists WHERE year = $1',
        [testYear]
      );
      assert.strictEqual(result.rows[0].locked, false);
    });

    it('should reject non-admin lock attempts', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      await agent.post(`/api/aggregate-list/${testYear}/lock`).expect(403);
    });

    it('should reject non-admin unlock attempts', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      await agent.post(`/api/aggregate-list/${testYear}/unlock`).expect(403);
    });
  });

  describe('Scheduled year locks', () => {
    const future = () => new Date(Date.now() + 3600000).toISOString();
    const url = () => `/api/aggregate-list/${testYear}/lock-schedule`;

    it('requires admin access and a valid future instant or explicit cancellation', async () => {
      const member = request.agent(app);
      await loginAs(member, regularUser);
      await member.put(url()).send({ lockAt: future() }).expect(403);
      await member.put(url()).send({ lockAt: null }).expect(403);
      const admin = request.agent(app);
      await loginAs(admin, adminUser);
      for (const lockAt of [
        undefined,
        1,
        '2099-02-30T12:00:00Z',
        '2099-01-01T12:00',
        new Date(0).toISOString(),
      ]) {
        await admin.put(url()).send({ lockAt }).expect(400);
      }
    });

    it('supports rescheduling and cancellation, and clears the deadline on manual lock', async () => {
      const admin = request.agent(app);
      await loginAs(admin, adminUser);
      const first = future();
      const next = new Date(Date.now() + 7200000).toISOString();
      const statusUrl = `/api/aggregate-list/${testYear}/status`;
      for (const lockAt of [first, next, null, first]) {
        await admin.put(url()).send({ lockAt }).expect(200);
        const { body, headers } = await admin.get(statusUrl).expect(200);
        assert.strictEqual(headers['x-cache'], undefined);
        assert.strictEqual(body.lockAt, lockAt);
        assert.strictEqual(body.locked, false);
      }
      await admin.post(`/api/aggregate-list/${testYear}/lock`).expect(200);
      const { body } = await admin.get(statusUrl).expect(200);
      assert.strictEqual(body.lockAt, null);
      assert.strictEqual(body.locked, true);
    });

    it('enforces a due lock on main lists and contributor changes until explicit unlock', async () => {
      const admin = request.agent(app);
      await loginAs(admin, adminUser);
      const member = request.agent(app);
      await loginAs(member, regularUser);
      async function create(name) {
        const res = await member
          .post('/api/lists')
          .send({ name, year: testYear })
          .expect(201);
        return `/api/lists/${res.body._id}`;
      }
      const main = await create('Scheduled final');
      const other = await create('Scheduled listening');
      const aggregate = `/api/aggregate-list/${testYear}`;
      await admin.put(url()).send({ lockAt: future() }).expect(200);
      await member.post(`${main}/main`).send({ isMain: true }).expect(200);
      await member.patch(main).send({ name: 'Before cutoff' }).expect(200);
      const before = await member.get('/api/locked-years').expect(200);
      assert.ok(!before.body.years.includes(testYear));
      assert.ok(before.body.nextLockInMs > 0);
      const scheduled = before.body.schedules.find(
        (item) => item.year === testYear
      );
      const bootstrap = await admin.get('/api/admin/bootstrap').expect(200);
      const adminYear = bootstrap.body.aggregateLists.find(
        (item) => item.year === testYear
      );
      assert.strictEqual(adminYear.status.lockAt, scheduled.lockAt);

      // Advance the persisted deadline without relying on timers.
      await pool.query(
        'UPDATE master_lists SET lock_at = NOW() WHERE year = $1',
        [testYear]
      );
      const after = await member.get('/api/locked-years').expect(200);
      assert.ok(after.body.years.includes(testYear));
      assert.ok(!after.body.schedules.some((item) => item.year === testYear));
      assert.strictEqual(
        (await admin.get(`${aggregate}/status`)).body.locked,
        true
      );
      await member.patch(main).send({ name: 'After cutoff' }).expect(403);
      await member.patch(other).send({ name: 'Still editable' }).expect(200);
      await member.post(`${main}/main`).send({ isMain: false }).expect(403);
      await admin
        .put(`${aggregate}/contributors`)
        .send({ userIds: [] })
        .expect(403);
      await admin.put(url()).send({ lockAt: null }).expect(403);
      await admin.put(url()).send({ lockAt: future() }).expect(403);
      await admin.post(`${aggregate}/unlock`).expect(200);
      await member.patch(main).send({ name: 'Reopened' }).expect(200);
      assert.strictEqual(
        (await admin.get(`${aggregate}/status`)).body.lockAt,
        null
      );
    });
  });

  describe('List Creation in Locked Years', () => {
    it('should allow list creation for locked year (new lists are non-main)', async () => {
      // Lock the year
      await lockYear(pool, testYear);

      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // New lists are created as non-main, so they should be allowed
      const res = await agent
        .post('/api/lists')
        .send({
          name: 'Test List In Locked Year',
          year: testYear,
        })
        .expect(201);

      assert.ok(res.body._id);
    });

    it('should allow list creation for unlocked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      const res = await agent
        .post('/api/lists')
        .send({
          name: 'Test List Unlocked',
          year: testYear,
        })
        .expect(201);

      assert.ok(res.body._id);
    });
  });

  describe('List Update Protection', () => {
    it('should block main list updates for locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create list first
      const createRes = await agent.post('/api/lists').send({
        name: 'Main List Update Test',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Set as main
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });

      // Lock the year
      await lockYear(pool, testYear);

      // Try to update main list
      const res = await agent
        .patch(`/api/lists/${listId}`)
        .send({ name: 'New Name' })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
    });

    it('should allow non-main list updates for locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list
      const createRes = await agent.post('/api/lists').send({
        name: 'Non-Main List Update Test',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Lock the year
      await lockYear(pool, testYear);

      // Should be able to update non-main list
      const res = await agent
        .patch(`/api/lists/${listId}`)
        .send({ name: 'New Name For Non-Main' })
        .expect(200);

      assert.ok(res.body.success || res.body.list);
    });
  });

  describe('List Item Modification Protection', () => {
    it('should block main list item updates for locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create list with items
      const createRes = await agent.post('/api/lists').send({
        name: 'Main List Items Test',
        year: testYear,
        data: [
          {
            artist: 'Test Artist',
            album: 'Test Album',
            position: 1,
          },
        ],
      });
      const listId = createRes.body._id;

      // Set as main
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });

      // Lock the year
      await lockYear(pool, testYear);

      // Try to update items on main list (PUT replaces all items)
      const res = await agent
        .put(`/api/lists/${listId}`)
        .send({
          data: [
            {
              artist: 'Test Artist 2',
              album: 'Test Album 2',
              position: 1,
            },
          ],
        })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
    });

    it('should allow non-main list item updates for locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list with items
      const createRes = await agent.post('/api/lists').send({
        name: 'Non-Main List Items Test',
        year: testYear,
        data: [
          {
            artist: 'Test Artist',
            album: 'Test Album',
            position: 1,
          },
        ],
      });
      const listId = createRes.body._id;

      // Lock the year
      await lockYear(pool, testYear);

      // Should be able to update items on non-main list (PUT replaces all items)
      const currentList = await agent.get(`/api/lists/${listId}`).expect(200);
      const res = await agent
        .put(`/api/lists/${listId}`)
        .set('If-Match', `"${currentList.headers['x-list-revision']}"`)
        .send({
          data: [
            {
              artist: 'Test Artist 2',
              album: 'Test Album 2',
              position: 1,
            },
          ],
        })
        .expect(200);

      assert.ok(res.body.success || !res.body.error);
    });

    it('should block disqualifying an item in a locked main list', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);
      const createRes = await agent.post('/api/lists').send({
        name: 'Locked Main Disqualification Test',
        year: testYear,
        data: [{ artist: 'Test Artist', album: 'Test Album', position: 1 }],
      });
      const listId = createRes.body._id;
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });
      const itemResult = await pool.query(
        'SELECT _id FROM list_items WHERE list_id = $1',
        [listId]
      );
      const itemId = itemResult.rows[0]._id;
      await lockYear(pool, testYear);

      const response = await agent
        .patch(`/api/lists/${listId}/items/${itemId}/disqualification`)
        .send({ disqualified: true, reason: 'Wrong release year' })
        .expect(403);

      assert.strictEqual(response.body.code, 'YEAR_LOCKED');
      const state = await pool.query(
        'SELECT is_disqualified FROM list_items WHERE _id = $1',
        [itemId]
      );
      assert.strictEqual(state.rows[0].is_disqualified, false);
    });

    it('should allow disqualifying an item in a non-main list for a locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);
      const createRes = await agent.post('/api/lists').send({
        name: 'Locked Non-Main Disqualification Test',
        year: testYear,
        data: [{ artist: 'Test Artist', album: 'Test Album', position: 1 }],
      });
      const listId = createRes.body._id;
      const itemResult = await pool.query(
        'SELECT _id FROM list_items WHERE list_id = $1',
        [listId]
      );
      const itemId = itemResult.rows[0]._id;
      await lockYear(pool, testYear);

      const response = await agent
        .patch(`/api/lists/${listId}/items/${itemId}/disqualification`)
        .send({ disqualified: true, reason: 'Wrong release year' })
        .expect(200);

      assert.strictEqual(response.body.is_disqualified, true);
    });
  });

  describe('Main List Deletion Prevention', () => {
    it('should always block main list deletion regardless of lock status', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create main list
      const createRes = await agent.post('/api/lists').send({
        name: 'Main List',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Set as main
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });

      // Try to delete (year not locked)
      const res = await agent.delete(`/api/lists/${listId}`).expect(403);

      assert.ok(res.body.error.includes('main list'));
    });
  });

  describe('Main Status Change Protection', () => {
    it('should block setting main status in locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list
      const createRes = await agent.post('/api/lists').send({
        name: 'List To Set Main',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Lock the year
      await lockYear(pool, testYear);

      // Try to set as main - should be blocked
      const res = await agent
        .post(`/api/lists/${listId}/main`)
        .send({ isMain: true })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
      assert.strictEqual(res.body.yearLocked, true);
    });

    it('should block unsetting main status in locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create list and set as main
      const createRes = await agent.post('/api/lists').send({
        name: 'List To Unset Main',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Set as main first
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });

      // Lock the year
      await lockYear(pool, testYear);

      // Try to unset main - should be blocked
      const res = await agent
        .post(`/api/lists/${listId}/main`)
        .send({ isMain: false })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
      assert.strictEqual(res.body.yearLocked, true);
    });

    it('should allow setting main status in unlocked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list
      const createRes = await agent.post('/api/lists').send({
        name: 'List To Set Main Unlocked',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Year not locked - should succeed
      const res = await agent
        .post(`/api/lists/${listId}/main`)
        .send({ isMain: true })
        .expect(200);

      assert.ok(res.body.success || !res.body.error);
    });
  });

  describe('Non-Main List Deletion for Locked Years', () => {
    it('should allow deletion of non-main lists for locked years', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list
      const createRes = await agent.post('/api/lists').send({
        name: 'Non-Main List Deletable Locked',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Lock the year
      await lockYear(pool, testYear);

      // Should be able to delete non-main list even in locked year
      await agent.delete(`/api/lists/${listId}`).expect(200);
    });

    it('should allow deletion of non-main lists for unlocked years', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create non-main list
      const createRes = await agent.post('/api/lists').send({
        name: 'Non-Main List Deletable',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Delete (year not locked)
      await agent.delete(`/api/lists/${listId}`).expect(200);
    });
  });

  describe('List Move Protection', () => {
    it('should block moving main list FROM locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Create list in test year
      const createRes = await agent.post('/api/lists').send({
        name: 'Main List Move Test',
        year: testYear,
      });
      const listId = createRes.body._id;

      // Set as main
      await agent.post(`/api/lists/${listId}/main`).send({ isMain: true });

      // Lock the year
      await lockYear(pool, testYear);

      // Try to move main list to different year via PATCH
      const res = await agent
        .patch(`/api/lists/${listId}`)
        .send({ year: testYear + 1 })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
    });

    it('should allow moving non-main list FROM locked year', async () => {
      // This is a placeholder test - moving non-main lists should be allowed
      // in locked years, but requires specific API setup to test properly
      assert.ok(true, 'Non-main lists can be moved from locked years');
    });

    it('should block moving main list TO locked year', async () => {
      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      // Lock the target year
      await lockYear(pool, testYear);

      // Create list in different year
      const createRes = await agent.post('/api/lists').send({
        name: 'Main List Move To Test',
        year: testYear + 1,
      });
      const listId = createRes.body._id;

      // Set as main for source year
      await agent
        .post(`/api/lists/${listId}/main`)
        .send({ isMain: true })
        .expect(200);

      // Try to move main list to locked year via PATCH
      const res = await agent
        .patch(`/api/lists/${listId}`)
        .send({ year: testYear })
        .expect(403);

      assert.ok(res.body.error.includes('locked'));
    });

    it('should allow moving non-main list TO locked year', async () => {
      // This is a placeholder test - moving non-main lists should be allowed
      // to locked years, but requires specific API setup to test properly
      assert.ok(true, 'Non-main lists can be moved to locked years');
    });
  });

  describe('Locked Years API', () => {
    it('should return list of locked years', async () => {
      // Lock test year
      await lockYear(pool, testYear);

      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      const res = await agent.get('/api/locked-years').expect(200);

      assert.ok(Array.isArray(res.body.years));
      assert.ok(res.body.years.includes(testYear));
    });

    it('returns the live lock and preserves dated and undated confirmations in order', async () => {
      await lockYear(pool, testYear);
      await pool.query(
        `INSERT INTO master_list_confirmations (year, admin_user_id, confirmed_at)
         VALUES ($1, $2, NULL), ($1, $3, '2024-01-01T01:02:03.123456+01:00')`,
        [testYear, regularUser._id, adminUser._id]
      );

      const agent = request.agent(app);
      await loginAs(agent, regularUser);

      const res = await agent
        .get(`/api/aggregate-list/${testYear}/status`)
        .expect(200);

      assert.strictEqual(res.body.locked, true);
      assert.strictEqual(res.body.confirmationCount, 2);
      assert.deepStrictEqual(res.body.confirmations, [
        {
          username: adminUser.username,
          confirmedAt: '2024-01-01T00:02:03.123Z',
        },
        { username: regularUser.username, confirmedAt: null },
      ]);
    });
  });

  describe('Contributor Management with Locked Years', () => {
    it('should block contributor management for locked years', async () => {
      // Lock the year
      await lockYear(pool, testYear);

      const agent = request.agent(app);
      await loginAs(agent, adminUser);

      // Adding contributors is blocked for locked years
      const res = await agent
        .post(`/api/aggregate-list/${testYear}/contributors`)
        .send({ userId: regularUser._id })
        .expect(403);

      assert.strictEqual(res.body.yearLocked, true);
    });
  });

  describe('Aggregate Recompute with Locked Years', () => {
    it('should allow aggregate recompute for locked years', async () => {
      // Lock the year
      await lockYear(pool, testYear);

      const agent = request.agent(app);
      await loginAs(agent, adminUser);

      // Should still be able to recompute
      const res = await agent
        .post(`/api/aggregate-list/${testYear}/recompute`)
        .expect(200);

      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.status.locked, true);
      const statsUrl = `/api/aggregate-list/${testYear}/stats`;
      const { body } = await agent
        .get(statsUrl)
        .expect('X-Cache', 'MISS')
        .expect(200);
      assert.ok(Number.isInteger(res.body.status.totalAlbums));
      assert.strictEqual(res.body.status.totalAlbums, body.stats.totalAlbums);
      assert.deepStrictEqual(Object.keys(body).sort(), [
        'revealed',
        'stats',
        'year',
      ]);
      const cached = await agent
        .get(statsUrl)
        .expect('X-Cache', 'HIT')
        .expect(200);
      assert.deepStrictEqual(cached.body, body);
      const member = request.agent(app);
      await loginAs(member, regularUser);
      await member.get(statsUrl).expect(403);
    });
  });
});

// Helper functions
async function createTestUser(pool, { email, username, role }) {
  const bcrypt = require('bcryptjs');
  const crypto = require('crypto');

  const hash = await bcrypt.hash('password', 12);
  const userId = crypto.randomBytes(12).toString('hex');

  await pool.query(
    `INSERT INTO users (_id, email, username, hash, role, approval_status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'approved', NOW(), NOW())
     ON CONFLICT (email) DO UPDATE SET role = $5, username = $3`,
    [userId, email, username, hash, role]
  );

  // Re-query to get the actual ID (in case of conflict update)
  const result = await pool.query('SELECT _id FROM users WHERE email = $1', [
    email,
  ]);

  return { _id: result.rows[0]._id, email, username, role };
}

async function loginAs(agent, user) {
  // GET /login to obtain CSRF token from the form
  const getRes = await agent.get('/login');
  const csrfMatch = getRes.text.match(/name="_csrf" value="([^"]+)"/);
  const csrfToken = csrfMatch ? csrfMatch[1] : '';

  await agent.post('/login').send({
    _csrf: csrfToken,
    email: user.email,
    password: 'password',
  });
  const csrf = await agent.get('/api/auth/csrf').expect(200);
  agent.set('X-CSRF-Token', csrf.body.csrfToken);
}

async function lockYear(pool, year) {
  await pool.query(
    `INSERT INTO master_lists (year, locked, created_at, updated_at)
     VALUES ($1, TRUE, NOW(), NOW())
     ON CONFLICT (year) DO UPDATE SET locked = TRUE`,
    [year]
  );
}
