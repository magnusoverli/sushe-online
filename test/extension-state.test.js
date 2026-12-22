const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function harness() {
  const storage = {
    apiCacheVersion: 1,
    apiUrl: 'https://old.test',
    authToken: 'old',
    tokenExpiresAt: Date.now() + 600000,
  };
  const chrome = {
    storage: {
      local: {
        get: async () => ({ ...storage }),
        set: async (updates) =>
          Object.assign(storage, globalThis.structuredClone(updates)),
        remove: async (keys) => {
          for (const key of [keys].flat()) delete storage[key];
        },
      },
    },
  };
  const context = vm.createContext({
    chrome,
    crypto: globalThis.crypto,
    TextEncoder: globalThis.TextEncoder,
    URL,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
  });
  for (const name of [
    'extension-constants',
    'shared-utils',
    'auth-state',
    'extension-state',
    'list-cache-service',
    'message-policy',
    'background-messages',
  ]) {
    vm.runInContext(
      fs.readFileSync(
        path.join(__dirname, '../browser-extension', `${name}.js`),
        'utf8'
      ),
      context
    );
  }
  const state = context.ExtensionState.createExtensionState({ chrome });
  return { storage, chrome, context, state };
}

test('startup storage snapshots cannot restore a token after logout', async () => {
  const { state, context, storage } = harness();
  const read = deferred();
  context.AuthState.loadFullState = () => read.promise;
  const loading = state.ensureLoaded();
  await state.logout();
  read.resolve({
    apiUrl: 'https://old.test',
    authToken: 'old',
    tokenExpiresAt: Date.now() + 600000,
  });
  await loading;
  assert.equal(state.get().authToken, null);
  assert.equal(storage.authToken, undefined);
});

for (const [failure, expectedEvents] of [
  ['none', ['cache', 'credentials']],
  ['cache', []],
  ['credentials', ['cache']],
]) {
  test(`logout invalidates the account before storage changes (failure: ${failure})`, async () => {
    const { state, storage, chrome } = harness();
    await state.ensureLoaded();
    const scope = state.capture();
    state.get().userLists = [{ _id: 'old-list' }];
    await state.persist(scope, { userLists: state.get().userLists });

    // The popup observes list changes as well as the credential changes
    // observed by the options page and worker.
    const events = [];
    const remove = chrome.storage.local.remove;
    chrome.storage.local.remove = async (keys) => {
      assert.equal(scope.isCurrent(), false);
      assert.equal(state.get().authToken, null);
      assert.equal(state.get().userLists.length, 0);
      const kind = keys.includes('authToken') ? 'credentials' : 'cache';
      if (kind === failure) throw new Error(`Cannot remove ${kind}`);
      await remove(keys);
      events.push(kind);
    };
    if (failure === 'none') await state.logout();
    else
      await assert.rejects(state.logout(), {
        message: `Cannot remove ${failure}`,
      });
    assert.deepEqual(events, expectedEvents);
    assert.equal(storage.authToken, failure === 'none' ? undefined : 'old');
    assert.equal(
      storage.userLists?.[0]._id,
      failure === 'cache' ? 'old-list' : undefined
    );
    assert.equal(storage.apiUrl, 'https://old.test');
  });
}

test('account changes invalidate scopes and both persistent and memory caches', async () => {
  const { state, storage } = harness();
  await state.ensureLoaded();
  const old = state.capture();
  state.get().userLists = [{ _id: 'old-list' }];
  await state.persist(old, {
    userLists: [{ _id: 'old-list' }],
    listsLastFetched: Date.now(),
  });
  await state.setAuth('new', Date.now() + 600000);
  assert.equal(old.isCurrent(), false);
  assert.equal(old.signal.aborted, true);
  await old.unauthorized();
  assert.equal(state.get().authToken, 'new');
  assert.equal(storage.userLists, undefined);
  assert.equal(
    await state.persist(old, { userLists: [{ _id: 'late' }] }),
    false
  );
  await state.ensureLoaded(true);
  assert.equal(state.get().userLists.length, 0);
});

test('cache owner guards a worker restart after an external token replacement', async () => {
  const { state, storage } = harness();
  await state.ensureLoaded();
  await state.persist(state.capture(), {
    userLists: [{ _id: 'old-list' }],
    listsLastFetched: Date.now(),
  });
  storage.authToken = 'replacement';
  await state.ensureLoaded(true);
  assert.equal(state.get().userLists.length, 0);
  assert.equal(storage.userLists, undefined);
});

test('late storage events cannot invalidate a newer account whose write is pending', async () => {
  const { state, chrome, storage } = harness();
  await state.ensureLoaded();
  await state.setAuth('first', Date.now() + 600000);
  const saving = deferred();
  const started = deferred();
  const set = chrome.storage.local.set;
  chrome.storage.local.set = async (updates) => {
    if (updates.authToken === 'second') {
      started.resolve();
      await saving.promise;
    }
    return set(updates);
  };
  const replacement = state.setAuth('second', Date.now() + 600000);
  await started.promise;
  const scope = state.capture();
  const changed = state.storageChanged({
    authToken: { oldValue: 'old', newValue: 'first' },
  });
  saving.resolve();
  await replacement;
  assert.equal(await changed, false);
  assert.equal(scope.isCurrent(), true);
  assert.equal(state.get().authToken, 'second');
  assert.equal(storage.authToken, 'second');
});

test('externally replaced credentials invalidate the scope and cached account', async () => {
  const { state, storage } = harness();
  await state.ensureLoaded();
  const old = state.capture();
  await state.persist(old, { userLists: [{ _id: 'old-list' }] });
  storage.authToken = 'replacement';
  assert.equal(
    await state.storageChanged({ authToken: { newValue: 'replacement' } }),
    true
  );
  assert.equal(old.isCurrent(), false);
  assert.equal(state.get().authToken, 'replacement');
  assert.equal(state.get().userLists.length, 0);
});

test('account-scoped requests cannot send new credentials to an old server', async () => {
  const { state } = harness();
  await state.ensureLoaded();
  const old = state.capture();
  await state.setApiUrl('https://new.test');
  await state.setAuth('new', Date.now() + 600000);
  await assert.rejects(
    old.request('https://old.test/api/lists'),
    /Account changed/
  );
  await assert.rejects(
    state.capture().request('https://old.test/api/lists'),
    /server/
  );
});

async function popupHarness(t, fetchLists) {
  const { state, context, chrome } = harness();
  await state.ensureLoaded();
  const now = Date.now();
  context.Date = { now: () => now };
  const capture = state.capture;
  const request = t.mock.fn(fetchLists);
  state.capture = () => ({ ...capture(), request });
  const groupLists = t.mock.method(context.SharedUtils, 'groupLists');
  const lists = context.ListCacheService.createListCacheService({
    state,
    render: async () => {},
    logger: { warn() {} },
  });
  let receive;
  chrome.runtime = {
    id: 'extension-id',
    getURL: (file) => `chrome-extension://extension-id/${file}`,
    onMessage: {
      addListener: (listener) => {
        receive = listener;
      },
    },
  };
  context.BackgroundMessages.install({
    chrome,
    state,
    lists,
    getAuthStatusResponse: () => ({ isAuthenticated: !!state.get().authToken }),
  });
  const { ACTIONS, LIST_CACHE_DURATION_MS } = context.ExtensionConstants;
  const sender = {
    id: chrome.runtime.id,
    url: chrome.runtime.getURL('popup.html'),
  };
  const popup = () =>
    new Promise((resolve) => {
      assert.equal(
        receive({ action: ACTIONS.GET_POPUP_STATE }, sender, resolve),
        true
      );
    });
  return {
    state,
    lists,
    popup,
    groupLists,
    request,
    cutoff: now - LIST_CACHE_DURATION_MS,
  };
}

test('popup groups once and refreshes in the background at the exact cache expiry', async (t) => {
  const pending = deferred();
  const { state, lists, popup, groupLists, request, cutoff } =
    await popupHarness(t, () => pending.promise);
  const data = state.get();
  data.userLists = [
    { _id: 'b', name: 'Bravo', year: 2025 },
    { _id: 'a', name: 'Alpha', year: 2025 },
    { _id: 'c', name: 'Other' },
  ];
  data.listsLastFetched = cutoff + 1;
  assert.equal((await lists.refresh()).fromCache, true);
  assert.equal(groupLists.mock.callCount(), 0);
  const fresh = await popup();
  assert.equal(fresh.stale, false);
  assert.equal(fresh.auth.isAuthenticated, true);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(groupLists.mock.callCount(), 1);

  data.listsLastFetched = cutoff;
  const stale = await popup();
  assert.equal(stale.stale, true);
  assert.equal(stale.fromCache, true);
  assert.equal(stale.lastFetched, cutoff);
  assert.deepEqual(
    Array.from(stale.lists[2025], (list) => list.name),
    ['Alpha', 'Bravo']
  );
  assert.equal(stale.lists.Uncategorized[0]._id, 'c');
  assert.equal(stale.flatLists[0]._id, 'b');
  assert.equal(groupLists.mock.callCount(), 2);
  assert.equal(request.mock.callCount(), 1);
  const joined = lists.refresh();
  pending.resolve({
    ok: true,
    json: async () => ({ changed: { name: 'New' } }),
  });
  await joined;
  assert.equal(request.mock.callCount(), 1);
  const updated = await popup();
  assert.equal(updated.stale, false);
  assert.equal(updated.flatLists[0]._id, 'changed');
});

test('cold popup waits for the first fetch and reports its failure without a second request', async (t) => {
  const { popup, request } = await popupHarness(t, async () => {
    throw new Error('offline');
  });
  const result = await popup();
  assert.equal(result.success, true);
  assert.equal(result.warning, 'offline');
  assert.equal(result.stale, true);
  assert.equal(result.fromCache, false);
  assert.equal(result.auth.isAuthenticated, true);
  assert.equal(request.mock.callCount(), 1);
});

test('an unauthorized list fetch returns signed-out popup state and stops further requests', async (t) => {
  const { popup, request } = await popupHarness(t, async () => ({
    status: 401,
  }));
  const result = await popup();
  assert.equal(result.warning, 'Not logged in');
  assert.equal(result.auth.isAuthenticated, false);
  assert.equal(result.count, 0);
  const next = await popup();
  assert.equal(next.auth.isAuthenticated, false);
  assert.equal(next.warning, undefined);
  assert.equal(request.mock.callCount(), 1);
});

test('empty lists stay fresh and failed manual refresh retains cached lists', async () => {
  const { state, context } = harness();
  await state.ensureLoaded();
  let calls = 0;
  let fail = false;
  const capture = state.capture;
  state.capture = () => ({
    ...capture(),
    request: async () => {
      calls++;
      if (fail) throw new Error('offline');
      return { ok: true, json: async () => ({}) };
    },
  });
  const lists = context.ListCacheService.createListCacheService({
    state,
    render: async () => {},
    logger: { warn() {} },
  });
  await lists.refresh();
  await lists.refresh();
  assert.equal(calls, 1);
  state.get().userLists = [{ _id: 'cached', name: 'Cached' }];
  fail = true;
  assert.equal((await lists.refresh(true)).fromCache, true);
  assert.equal(lists.response().count, 1);
});

test('forced refresh callers waiting on one passive request share one follow-up', async () => {
  const { state, context } = harness();
  await state.ensureLoaded();
  const first = deferred();
  let calls = 0;
  const capture = state.capture;
  state.capture = () => ({
    ...capture(),
    request: async () => {
      if (++calls === 1) await first.promise;
      return { ok: true, json: async () => ({}) };
    },
  });
  const lists = context.ListCacheService.createListCacheService({
    state,
    render: async () => {},
  });
  const passive = lists.refresh();
  while (!calls) await Promise.resolve();
  const forces = [lists.refresh(true), lists.refresh(true)];
  first.resolve();
  await Promise.all([passive, ...forces]);
  assert.equal(calls, 2);
});

test('replacement account fetch does not join an old request or accept its late response', async () => {
  const { state, context, storage } = harness();
  await state.ensureLoaded();
  const old = deferred();
  let calls = 0;
  const capture = state.capture;
  state.capture = () => ({
    ...capture(),
    request: async () => {
      if (++calls === 1) return old.promise;
      return { ok: true, json: async () => ({ new: { name: 'New account' } }) };
    },
  });
  const lists = context.ListCacheService.createListCacheService({
    state,
    render: async () => {},
    logger: { warn() {} },
  });
  const oldRead = lists.refresh();
  while (!calls) await Promise.resolve();
  await state.setAuth('replacement', Date.now() + 600000);
  await lists.refresh();
  old.resolve({
    ok: true,
    json: async () => ({ old: { name: 'Previous account' } }),
  });
  await oldRead;
  assert.equal(calls, 2);
  assert.equal(lists.response().flatLists[0]._id, 'new');
  assert.equal(storage.userLists[0]._id, 'new');
});

test('an addition during a forced list refresh requires a newer count snapshot', async () => {
  const { state, context } = harness();
  await state.ensureLoaded();
  const first = deferred();
  let calls = 0;
  const capture = state.capture;
  state.capture = () => ({
    ...capture(),
    request: async () => {
      const count = ++calls === 1 ? 0 : 1;
      if (count === 0) await first.promise;
      return {
        ok: true,
        json: async () => ({ list: { name: 'List', count } }),
      };
    },
  });
  const lists = context.ListCacheService.createListCacheService({
    state,
    render: async () => {},
  });
  const refreshing = lists.refresh(true);
  while (!calls) await Promise.resolve();
  await lists.rememberList(
    { _id: 'list', name: 'List' },
    true,
    state.capture()
  );
  const afterAdd = lists.refresh(true);
  first.resolve();
  await Promise.all([refreshing, afterAdd]);
  assert.equal(calls, 2);
  assert.equal(lists.find('list').count, 1);
});

test('a renewed expiry keeps the account, its scopes and its caches', async () => {
  const { state, storage } = harness();
  await state.ensureLoaded();
  const scope = state.capture();
  await state.persist(scope, {
    userLists: [{ _id: 'kept' }],
    listsLastFetched: Date.now(),
  });
  const later = Date.now() + 90 * 86400000;
  assert.equal(await state.extendExpiry(scope, later), true);
  assert.equal(storage.tokenExpiresAt, later);
  assert.equal(storage.authToken, 'old');
  assert.equal(scope.isCurrent(), true);
  // The storage event for our own write is not an account change.
  assert.equal(await state.storageChanged({ tokenExpiresAt: {} }), false);
  await state.ensureLoaded(true);
  assert.equal(state.get().userLists.length, 1);
  // Never shortens, and never touches a newer account.
  assert.equal(await state.extendExpiry(scope, Date.now() + 1000), false);
  await state.setAuth('new', Date.now() + 600000);
  assert.equal(await state.extendExpiry(scope, later + 1), false);
  assert.notEqual(storage.tokenExpiresAt, later + 1);
});

function renewalHarness({ expiresInDays, response }) {
  const { state, storage, context } = harness();
  storage.tokenExpiresAt = Date.now() + expiresInDays * 86400000;
  const session = {};
  const chrome = {
    storage: {
      session: {
        get: async () => ({ ...session }),
        set: async (data) => Object.assign(session, data),
      },
    },
  };
  const requests = [];
  context.Response = globalThis.Response;
  context.fetch = async (url, options) => {
    requests.push({ url, options });
    return new globalThis.Response(JSON.stringify(response.body), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, '../browser-extension/token-renewal.js'),
      'utf8'
    ),
    context
  );
  const renewal = context.TokenRenewal.createTokenRenewal({ chrome, state });
  return { renewal, storage, requests, state };
}

test('tokens near expiry are extended once, with the bearer token only', async () => {
  const extended = new Date(Date.now() + 90 * 86400000);
  const { renewal, storage, requests, state } = renewalHarness({
    expiresInDays: 10,
    response: { status: 200, body: { expiresAt: extended.toISOString() } },
  });
  assert.equal(await renewal.maybeRenew(), true);
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    'https://old.test/api/auth/extension-token/extend'
  );
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer old');
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(storage.tokenExpiresAt, extended.getTime());
  assert.equal(state.get().authToken, 'old');
  // Not due any more, and attempts are spaced out.
  assert.equal(await renewal.maybeRenew(), false);
  assert.equal(requests.length, 1);
});

test('tokens far from expiry, and failed renewals, leave sign-in untouched', async () => {
  const fresh = renewalHarness({
    expiresInDays: 60,
    response: { status: 200, body: {} },
  });
  assert.equal(await fresh.renewal.maybeRenew(), false);
  assert.equal(fresh.requests.length, 0);

  const before = Date.now() + 5 * 86400000;
  const rejected = renewalHarness({
    expiresInDays: 5,
    response: { status: 404, body: {} },
  });
  rejected.storage.tokenExpiresAt = before;
  assert.equal(await rejected.renewal.maybeRenew(), false);
  assert.equal(rejected.storage.tokenExpiresAt, before);
  assert.equal(rejected.state.get().authToken, 'old');
});
