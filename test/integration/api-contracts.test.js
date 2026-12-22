const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { PgDatastore } = require('../../db/postgres');
const {
  changePasswordHash,
} = require('../../db/repositories/password-mutations');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const testServer = require('../helpers/test-server');
const { createAuthService } = require('../../services/auth-service');
const { generateExtensionToken } = require('../../services/auth-utils-service');

async function checkPasswordRotation(api, db, userId, auth) {
  const {
    rows: [user],
  } = await db.raw('SELECT hash FROM users WHERE _id = $1', [userId]);
  const next = await bcrypt.hash('rotated-contract-password', 4);
  const readLists = () => api.get('/api/lists').set('Authorization', auth);
  assert.equal(await changePasswordHash(db, userId, next, 'stale'), false);
  await readLists().expect(200);
  assert.equal(await changePasswordHash(db, userId, next, user.hash), true);
  await readLists().expect(401);
  assert.equal(await changePasswordHash(db, userId, next, user.hash), false);
}

async function checkGroupIds(api, auth, created) {
  const send = (request) => request.set('Authorization', auth);
  const list = `/api/lists/${created._id}`;
  async function verify(expected) {
    assert.equal(typeof expected, 'string');
    const metadata = await send(api.get('/api/lists')).expect(200);
    assert.equal(metadata.body[created._id].groupId, expected);
    const exported = await send(api.get(`${list}?export=true`)).expect(200);
    assert.equal(exported.body._metadata.group_id, expected);
    const groups = await send(api.get('/api/groups')).expect(200);
    assert.ok(groups.body.some((group) => group._id === expected));
    return groups.body;
  }
  await verify(created.groupId);
  const moved = await send(api.post(`${list}/move`))
    .send({ year: 2024 })
    .expect(200);
  const groups = await verify(moved.body.groupId);
  assert.ok(!groups.some((group) => group._id === created.groupId));
  const yearly = await send(api.post('/api/lists'))
    .send({ name: 'Yearly', year: 2024 })
    .expect(201);
  assert.equal(yearly.body.groupId, moved.body.groupId);
  const custom = await send(api.post('/api/groups'))
    .send({ name: 'Collection' })
    .expect(201);
  const groupId = custom.body._id;
  const customMove = await send(api.post(`${list}/move`))
    .send({ groupId })
    .expect(200);
  assert.equal(customMove.body.groupId, groupId);
  await verify(groupId);
  const other = await send(api.post('/api/lists'))
    .send({ name: 'Other', groupId })
    .expect(201);
  assert.equal(other.body.groupId, groupId);
  await send(api.delete(`/api/groups/${groupId}`)).expect(409);
  await send(api.delete(`/api/groups/${groupId}?force=true`)).expect(200);
  const remaining = await send(api.get('/api/groups')).expect(200);
  const fallback = remaining.body.find(
    (group) => group.name === 'Uncategorized'
  );
  await verify(fallback._id);
}

async function checkComments(api, pool, id, auth, otherAuth) {
  const albumId = randomUUID();
  const path = `/api/lists/${id}/items/${albumId}`;
  const both = { comments: 'first', comments_2: 'second' };
  try {
    await pool.query(
      'INSERT INTO albums(album_id,artist,album) VALUES ($1,$1,$1)',
      [albumId]
    );
    await pool.query(
      'INSERT INTO list_items(_id,list_id,album_id,position) VALUES ($1,$2,$1,1)',
      [albumId, id]
    );
    const revision = (
      await pool.query('SELECT revision FROM lists WHERE _id=$1', [id])
    ).rows[0].revision;
    const write = (body, rev = revision, route = 'comments', token = auth) =>
      api
        .patch(`${path}/${route}`)
        .set('Authorization', token)
        .set('If-Match', `"${rev}"`)
        .send(body);
    await api.patch(`${path}/comments`).send(both).expect(401);
    await write(both, revision, 'comments', otherAuth).expect(404);
    for (const invalid of [
      {},
      { ...both, comments_2: 42 },
      { ...both, position: 2 },
    ])
      await write(invalid).expect(400);
    const saved = await write(both).expect(200);
    assert.equal(saved.body.listId, id);
    assert.equal(BigInt(saved.body.revision), BigInt(revision) + 1n);
    await write({ comments: 'stale' }).expect(412);
    const cleared = await write({ comments: null }, saved.body.revision).expect(
      200
    );
    const item = await api
      .get(`/api/lists/${id}`)
      .set('Authorization', auth)
      .expect(200);
    assert.equal(item.body[0].comments_2, 'second');
    assert.ok(!item.body[0].comments);
    const legacy = await write(
      { comment: 'one' },
      cleared.body.revision,
      'comment'
    ).expect(200);
    await write({ comment: 'two' }, legacy.body.revision, 'comment2').expect(
      200
    );
  } finally {
    await pool.query(
      'DELETE FROM list_items WHERE list_id=$1 AND album_id=$2',
      [id, albumId]
    );
    await pool.query('DELETE FROM albums WHERE album_id=$1', [albumId]);
  }
}

test(
  'authenticated API contracts enforce payloads, ownership, credentials, CSRF and concurrent revisions',
  { timeout: 30000 },
  async () => {
    assert.ok(process.env.DATABASE_URL);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const ids = [randomUUID(), randomUUID()];
    const db = new PgDatastore(pool);
    const authService = createAuthService({ db });
    const tokens = [];
    const api = request(testServer);
    try {
      for (let i = 0; i < ids.length; i++) {
        const {
          rows: [user],
        } = await pool.query(
          "INSERT INTO users (_id,email,username,hash,role,approval_status) VALUES ($1,$2,$1,$3,'user','approved') RETURNING auth_version",
          [
            ids[i],
            `${ids[i]}@contract.test`,
            await bcrypt.hash('synthetic-contract-password', 4),
          ]
        );
        const { token } = await authService.createExtensionToken(
          ids[i],
          'api-contract',
          generateExtensionToken,
          user.auth_version
        );
        tokens.push(token);
      }
      const auth = `Bearer ${tokens[0]}`;
      await api
        .post('/api/lists')
        .send({ name: 'Anonymous', data: [] })
        .expect(401);
      for (const data of [
        { name: 'Wrong field', albums: [] },
        { name: 'Wrong type', data: {} },
      ])
        await api
          .post('/api/lists')
          .set('Authorization', auth)
          .send(data)
          .expect(400);
      const created = await api
        .post('/api/lists')
        .set('Authorization', auth)
        .send({ name: 'Contract', data: [] })
        .expect(201);
      assert.equal(created.body.success, true);
      assert.equal(created.body.count, 0);
      const id = created.body._id;
      assert.equal(
        (await pool.query('SELECT user_id FROM lists WHERE _id=$1', [id]))
          .rows[0].user_id,
        ids[0]
      );
      const read = await api
        .get(`/api/lists/${id}`)
        .set('Authorization', auth)
        .expect(200);
      assert.deepEqual(read.body, []);
      const revision = read.headers['x-list-revision'];
      assert.ok(revision);
      await api
        .put(`/api/lists/${id}`)
        .set('Authorization', auth)
        .send({ data: [] })
        .expect(428);
      await api
        .put(`/api/lists/${id}`)
        .set('Authorization', `Bearer ${tokens[1]}`)
        .set('If-Match', revision)
        .send({ data: [] })
        .expect(404);
      const results = await Promise.all(
        [0, 1].map((index) =>
          request(
            index === 0 ? testServer : process.env.SECOND_APP_URL || testServer
          )
            .put(`/api/lists/${id}`)
            .set('Authorization', auth)
            .set('If-Match', revision)
            .send({ data: [] })
        )
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 412]);
      await checkComments(api, pool, id, auth, `Bearer ${tokens[1]}`);
      await checkGroupIds(api, auth, created.body);
      await api
        .get('/admin/restore/missing/status')
        .set('Authorization', auth)
        .expect(403);
      const agent = request.agent(testServer);
      const page = await agent.get('/login');
      await agent
        .post('/login')
        .send({
          _csrf: page.text.match(/name="_csrf" value="([^"]+)"/)[1],
          email: `${ids[0]}@contract.test`,
          password: 'synthetic-contract-password',
        })
        .expect(302);
      await agent.get('/api/lists').expect(200);
      await agent
        .get('/api/lists')
        .set('Authorization', 'Bearer invalid')
        .expect(401);
      await agent
        .post('/api/lists')
        .send({ name: 'No CSRF', data: [] })
        .expect(403);
      const sessionCsrf = await agent.get('/api/auth/csrf').expect(200);
      await agent
        .post('/api/lists')
        .set('X-CSRF-Token', sessionCsrf.body.csrfToken)
        .send({ name: 'Valid session write', data: [] })
        .expect(201);
      const bearerOverSession = await agent
        .get('/api/lists')
        .set('Authorization', `Bearer ${tokens[1]}`)
        .expect(200);
      assert.ok(!JSON.stringify(bearerOverSession.body).includes(id));
      await checkPasswordRotation(api, db, ids[0], auth);
    } finally {
      await pool.query('DELETE FROM extension_tokens WHERE user_id=ANY($1)', [
        ids,
      ]);
      await pool.query('DELETE FROM users WHERE _id=ANY($1)', [ids]);
      await pool.end();
    }
  }
);
