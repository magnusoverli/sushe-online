const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness(overrides = {}) {
  const session = {};
  const tabCalls = [];
  const timers = [];
  const local = {};
  const runtime = {
    id: 'extension-id',
    getURL: (page) => `chrome-extension://extension-id/${page}`,
    sendMessage: async () => ({ success: true }),
  };
  const chrome = {
    runtime,
    tabs: {
      create: async () => ({ id: 42 }),
      update: async (...args) => {
        tabCalls.push(['update', ...args]);
      },
      query: async () => [{ id: 7 }],
      remove: async (...args) => {
        tabCalls.push(['remove', ...args]);
      },
    },
    storage: {
      session: {
        get: async () => ({ ...session }),
        set: async (data) => Object.assign(session, data),
        remove: async (keys) => {
          for (const key of [keys].flat()) delete session[key];
        },
      },
      local: { set: async (data) => Object.assign(local, data) },
    },
  };
  const context = vm.createContext({
    chrome,
    URL,
    AbortSignal: globalThis.AbortSignal,
  });
  for (const file of [
    'extension-constants.js',
    'shared-utils.js',
    'message-policy.js',
    'server-access.js',
    'login-flow.js',
  ]) {
    vm.runInContext(
      readFileSync(path.join(__dirname, '../browser-extension', file), 'utf8'),
      context
    );
  }
  const flow = context.ExtensionLoginFlow.createLoginFlow({
    chrome,
    getApiBase: () => 'https://sushe.test',
    fetch: async () => ({ ok: true, json: async () => ({ valid: true }) }),
    setTimer: (callback) => timers.push(callback),
    ...overrides,
  });
  return { context, chrome, runtime, flow, session, local, tabCalls, timers };
}

test('extension controls accept their own top-level pages with or without tabs', () => {
  const { context, runtime } = harness();
  const { ACTIONS } = context.ExtensionConstants;
  for (const page of ['options.html', 'popup.html']) {
    for (const tab of [undefined, { id: 12 }]) {
      for (const action of [
        ACTIONS.UPDATE_API_URL,
        ACTIONS.CONNECT,
        ACTIONS.LOGOUT,
        ACTIONS.GET_POPUP_STATE,
      ]) {
        assert.equal(
          context.ExtensionMessagePolicy.isAllowedMessage(
            { action },
            { id: runtime.id, url: runtime.getURL(page), tab, frameId: 0 },
            runtime
          ),
          true
        );
      }
    }
  }
});

test('privileged messages reject content scripts, other extensions, subframes and malformed senders', () => {
  const { context, runtime } = harness();
  const good = {
    id: runtime.id,
    url: runtime.getURL('options.html'),
    frameId: 0,
  };
  for (const sender of [
    undefined,
    { ...good, id: 'another-extension' },
    { ...good, frameId: 1 },
    { ...good, url: 'https://sushe.test/extension/auth', tab: { id: 1 } },
    { ...good, url: 'https://rateyourmusic.com/', tab: { id: 1 } },
    { ...good, url: runtime.getURL('content-script.js') },
    { ...good, url: 'not a URL' },
  ]) {
    for (const action of [
      'updateApiUrl',
      'connectExtension',
      'logout',
      'getPopupState',
    ]) {
      assert.equal(
        context.ExtensionMessagePolicy.isAllowedMessage(
          { action },
          sender,
          runtime
        ),
        false
      );
    }
  }
  for (const message of [
    null,
    {},
    { action: 1 },
    { action: 'unknown' },
    { action: 'getAuthStatus' },
    { action: 'getLists' },
  ]) {
    assert.equal(
      context.ExtensionMessagePolicy.isAllowedMessage(message, good, runtime),
      false
    );
  }
});

test('RYM-only actions require a real RYM content-script sender', () => {
  const { context, runtime } = harness();
  for (const action of [
    'rymPageLoaded',
    'getAlbumPresence',
    'openAlbumInSushe',
  ]) {
    for (const [url, allowed] of [
      ['https://rateyourmusic.com/release/album/test', true],
      ['https://www.rateyourmusic.com/', true],
      ['https://rateyourmusic.com.evil.test/', false],
      ['https://evilrateyourmusic.com/', false],
      ['https://sushe.test/extension/auth', false],
    ]) {
      assert.equal(
        context.ExtensionMessagePolicy.isAllowedMessage(
          { action },
          { id: runtime.id, url, tab: { id: 1 }, frameId: 0 },
          runtime
        ),
        allowed
      );
    }
  }
});

test('instance URLs are canonical origins supported by login and manifest permissions', () => {
  const normalize = harness().context.SharedUtils.normalizeApiUrl;
  assert.equal(normalize(' https://SuShe.test:443/ '), 'https://sushe.test');
  assert.equal(normalize('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(normalize('http://127.0.0.1:4000'), 'http://127.0.0.1:4000');
  for (const value of [
    null,
    {},
    '',
    'not a URL',
    'http://sushe.test',
    'ftp://sushe.test',
    'https://user:password@sushe.test',
    'https://sushe.test/login',
    'https://sushe.test/?next=foo',
    'https://sushe.test/#login',
    'http://[::1]:3000',
  ]) {
    assert.throws(() => normalize(value));
  }
});

test('UI requests surface negative responses, absent responses and transport failures', async () => {
  const { context, runtime } = harness();
  const send = context.SharedUtils.sendCheckedMessage;
  for (const response of [undefined, { success: false, error: 'Denied' }]) {
    runtime.sendMessage = async () => response;
    await assert.rejects(send('connectExtension'));
  }
  runtime.sendMessage = async () => {
    throw new Error('Worker unavailable');
  };
  await assert.rejects(send('logout'), /Worker unavailable/);
  runtime.sendMessage = async () => ({
    success: true,
    apiUrl: 'https://sushe.test',
  });
  assert.equal((await send('updateApiUrl')).apiUrl, 'https://sushe.test');
});

const completion = { token: 'a'.repeat(43), expiresAt: '2099-01-01T00:00:00Z' };
const authSender = {
  tab: { id: 42 },
  frameId: 0,
  url: 'https://sushe.test/extension/auth',
};

test('cancelled, expired, wrong-tab and rejected login completions never persist credentials', async () => {
  const { flow, session, local } = harness();
  await flow.begin();
  await assert.rejects(
    flow.complete(completion, { ...authSender, tab: { id: 43 } }),
    /No matching/
  );
  session.pendingExtensionLogin.expiresAt = 0;
  await assert.rejects(flow.complete(completion, authSender), /No matching/);
  await flow.begin();
  await flow.cancel();
  await assert.rejects(flow.complete(completion, authSender), /No matching/);
  assert.deepEqual(local, {});
  const rejected = harness({ fetch: async () => ({ ok: false }) });
  await rejected.flow.begin();
  await assert.rejects(
    rejected.flow.complete(completion, authSender),
    /rejected/
  );
  assert.deepEqual(rejected.local, {});
});

test('failed tab navigation clears pending login and can be retried', async () => {
  const { chrome, flow, session } = harness();
  chrome.tabs.update = async () => {
    throw new Error('Tab closed');
  };
  await assert.rejects(flow.begin(), /Tab closed/);
  assert.deepEqual(session, {});
  chrome.tabs.update = async () => {};
  await flow.begin();
  assert.equal(session.pendingExtensionLogin.returnTabId, 7);
  assert.equal(session.pendingExtensionLogin.tabId, 42);
});

test('transient validation failure leaves login retryable but success is single use', async () => {
  let attempt = 0;
  const { flow, local } = harness({
    fetch: async () => {
      if (++attempt === 1) throw new Error('offline');
      return { ok: true, json: async () => ({ valid: true }) };
    },
  });
  await flow.begin();
  await assert.rejects(flow.complete(completion, authSender), /offline/);
  await flow.complete(completion, authSender);
  assert.equal(local.authToken, completion.token);
  await assert.rejects(flow.complete(completion, authSender), /No matching/);
});

test('login validation uses the configured origin, bearer-only auth and a timeout shorter than the page handshake', async () => {
  let request;
  const { flow, local } = harness({
    fetch: async (...args) => {
      request = args;
      return { ok: true, json: async () => ({ valid: true }) };
    },
  });
  await flow.begin();
  await flow.complete(completion, authSender);
  assert.equal(request[0], 'https://sushe.test/api/auth/validate-token');
  assert.equal(request[1].credentials, 'omit');
  assert.equal(request[1].headers.Authorization, `Bearer ${completion.token}`);
  assert.equal(request[2], 10000);
  assert.equal(local.authToken, completion.token);
});

test('the authorization page learns only about the login this extension opened in that tab', async () => {
  const { flow, context, runtime } = harness();
  assert.equal((await flow.isPending(authSender)).pending, false);
  await flow.begin();
  assert.equal((await flow.isPending(authSender)).pending, true);
  for (const sender of [
    { ...authSender, tab: { id: 43 } },
    { ...authSender, frameId: 1 },
    { ...authSender, url: 'https://evil.test/extension/auth' },
    { ...authSender, url: 'https://sushe.test/login' },
    { ...authSender, url: 'not a URL' },
  ])
    assert.equal((await flow.isPending(sender)).pending, false);
  const { ACTIONS } = context.ExtensionConstants;
  const allowed = (sender) =>
    context.ExtensionMessagePolicy.isAllowedMessage(
      { action: ACTIONS.CHECK_LOGIN_PENDING },
      { id: runtime.id, ...sender },
      runtime
    );
  assert.equal(allowed(authSender), true);
  assert.equal(
    allowed({ ...authSender, url: 'https://rateyourmusic.com/' }),
    false
  );
  assert.equal(
    allowed({ url: runtime.getURL('popup.html'), frameId: 0 }),
    false
  );
});

test('pending login checks fail closed at expiry and on session read failure', async () => {
  const { flow, chrome, session } = harness();
  await flow.begin();
  session.pendingExtensionLogin.expiresAt = Date.now();
  assert.equal((await flow.isPending(authSender)).pending, false);
  await flow.begin();
  chrome.storage.session.get = async () => {
    throw new Error('Storage unavailable');
  };
  assert.equal((await flow.isPending(authSender)).pending, false);
});

test('a completed login closes its tab and returns to the tab it started from', async () => {
  const { flow, tabCalls, timers } = harness();
  await flow.begin();
  tabCalls.length = 0;
  await flow.complete(completion, authSender);
  assert.equal(timers.length, 1);
  assert.deepEqual(tabCalls, []);
  await timers[0]();
  assert.deepEqual(JSON.parse(JSON.stringify(tabCalls)), [
    ['update', 7, { active: true }],
    ['remove', 42],
  ]);
});

test('closing the login tab is best effort and never fails the login', async () => {
  const { flow, chrome, timers, local } = harness();
  chrome.tabs.query = async () => {
    throw new Error('No window');
  };
  await flow.begin();
  chrome.tabs.remove = async () => {
    throw new Error('Tab already closed');
  };
  await flow.complete(completion, authSender);
  await timers[0]();
  assert.equal(local.authToken, completion.token);
});

test('an open SuShe tab is recognised by its web app manifest', async () => {
  const detect = harness().context.SharedUtils.detectSusheOrigin;
  const probes = [];
  const serve =
    (manifest, ok = true) =>
    async (url, options, timeout) => {
      probes.push({ url, options, timeout });
      return { ok, json: async () => manifest };
    };
  assert.equal(
    await detect(
      'https://sushe.test/list/2025?x=1',
      serve({ short_name: 'SuShe' })
    ),
    'https://sushe.test'
  );
  assert.equal(probes[0].url, 'https://sushe.test/manifest.json');
  assert.equal(probes[0].timeout, 3000);
  assert.equal(
    await detect('http://localhost:3000/', serve({ short_name: 'SuShe' })),
    'http://localhost:3000'
  );
  assert.equal(
    await detect('https://other.test/', serve({ short_name: 'Other' })),
    null
  );
  assert.equal(
    await detect('https://sushe.test/', serve({ short_name: 'SuShe' }, false)),
    null
  );
  const failing = async () => {
    throw new Error('offline');
  };
  assert.equal(await detect('https://sushe.test/', failing), null);
  probes.length = 0;
  for (const url of [
    'chrome://extensions/',
    'http://insecure.test/',
    'not a URL',
  ])
    assert.equal(await detect(url, serve({ short_name: 'SuShe' })), null);
  assert.equal(probes.length, 0);
});

function fakeServerAccess(granted = new Set()) {
  const scripts = [];
  const chrome = {
    permissions: {
      contains: async ({ origins }) => origins.every((o) => granted.has(o)),
      request: async ({ origins }) => origins.every((o) => granted.has(o)),
    },
    scripting: {
      getRegisteredContentScripts: async ({ ids }) =>
        scripts.filter((script) => ids.includes(script.id)),
      unregisterContentScripts: async ({ ids }) => {
        for (const id of ids)
          scripts.splice(
            scripts.findIndex((script) => script.id === id),
            1
          );
      },
      registerContentScripts: async (added) => scripts.push(...added),
    },
  };
  return { chrome, scripts, granted };
}

test('server access is asked for per server, without the port', () => {
  const { context } = harness();
  const { serverPattern, authPagePatterns, serverHost } = context.ServerAccess;
  assert.equal(serverPattern('https://sushe.test'), 'https://sushe.test/*');
  assert.equal(serverPattern('http://localhost:3000'), 'http://localhost/*');
  assert.equal(serverHost('http://localhost:3000'), 'localhost:3000');
  assert.deepEqual(Array.from(authPagePatterns('https://sushe.test:8443')), [
    'https://sushe.test/extension/auth',
    'https://sushe.test/extension/auth*',
  ]);
});

test('a refused or failed access request resolves false', async () => {
  const { context } = harness();
  const { requestServerAccess } = context.ServerAccess;
  assert.equal(
    await requestServerAccess('https://sushe.test', {
      request: async () => false,
    }),
    false
  );
  assert.equal(
    await requestServerAccess('https://sushe.test', {
      request: () => Promise.reject(new Error('not optional')),
    }),
    false
  );
  assert.equal(
    await requestServerAccess('not a url', { request: async () => true }),
    false
  );
});

test('the authorization page script follows the server and its access', async () => {
  const { context } = harness();
  const fake = fakeServerAccess(new Set(['https://sushe.test/*']));
  const access = context.ServerAccess.createServerAccess({
    chrome: fake.chrome,
  });
  assert.equal(await access.syncAuthScript('https://sushe.test'), true);
  assert.deepEqual(
    fake.scripts.map((script) => Array.from(script.matches)),
    [
      [
        'https://sushe.test/extension/auth',
        'https://sushe.test/extension/auth*',
      ],
    ]
  );
  // Another server without access: the old registration goes away.
  assert.equal(await access.syncAuthScript('https://other.test'), false);
  assert.deepEqual(fake.scripts, []);
  assert.equal(await access.syncAuthScript(null), false);
});

test('login waits for server access and resumes once it is allowed', async () => {
  const fake = fakeServerAccess();
  const created = [];
  const { context, chrome, session } = harness();
  chrome.tabs.create = async (tab) => {
    created.push(tab);
    return { id: 42 };
  };
  const access = context.ServerAccess.createServerAccess({
    chrome: fake.chrome,
  });
  const flow = context.ExtensionLoginFlow.createLoginFlow({
    chrome,
    access,
    getApiBase: () => 'https://sushe.test',
    setTimer: () => {},
  });
  const waiting = await flow.begin();
  assert.equal(waiting.waitingForAccess, true);
  assert.equal(created.length, 0);
  assert.equal(session.loginAwaitingServerAccess.origin, 'https://sushe.test');
  // Unrelated permission changes do not start a login.
  assert.equal((await flow.resumeAfterAccess()).resumed, false);
  fake.granted.add('https://sushe.test/*');
  assert.equal((await flow.resumeAfterAccess()).resumed, true);
  assert.equal(created.length, 1);
  assert.equal(session.loginAwaitingServerAccess, undefined);
  assert.equal(session.pendingExtensionLogin.origin, 'https://sushe.test');
  assert.equal(fake.scripts.length, 1);
  // Only once.
  assert.equal((await flow.resumeAfterAccess()).resumed, false);
});

test('a waiting login expires and can be cancelled', async () => {
  const fake = fakeServerAccess();
  const { context, chrome, session } = harness();
  const access = context.ServerAccess.createServerAccess({
    chrome: fake.chrome,
  });
  const flow = context.ExtensionLoginFlow.createLoginFlow({
    chrome,
    access,
    getApiBase: () => 'https://sushe.test',
  });
  await flow.begin();
  await flow.cancel();
  assert.equal(session.loginAwaitingServerAccess, undefined);
  await flow.begin();
  session.loginAwaitingServerAccess.expiresAt = 0;
  fake.granted.add('https://sushe.test/*');
  assert.equal((await flow.resumeAfterAccess()).resumed, false);
});

test('connecting sends one message during the click and cancels a declined wait', async () => {
  const { context, runtime } = harness();
  const { ACTIONS } = context.ExtensionConstants;
  const sent = [];
  let answer;
  context.chrome.permissions = {
    request: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  };
  const pending = context.ServerAccess.signInWithAccess(
    'https://sushe.test',
    async (action, data) => {
      sent.push(action);
      return action === ACTIONS.CONNECT
        ? { success: true, waitingForAccess: true, apiUrl: data.apiUrl }
        : { success: true };
    }
  );
  // Sent synchronously, so a popup closed by the prompt has already asked.
  assert.deepEqual(sent, [ACTIONS.CONNECT]);
  const result = await pending;
  assert.equal(result.outcome, 'waiting');
  answer(false);
  assert.equal(await result.granted, false);
  assert.deepEqual(sent, [ACTIONS.CONNECT, ACTIONS.CANCEL_ACCESS_WAIT]);
  for (const action of [ACTIONS.CONNECT, ACTIONS.CANCEL_ACCESS_WAIT])
    assert.equal(
      context.ExtensionMessagePolicy.isAllowedMessage(
        { action },
        { id: runtime.id, url: runtime.getURL('popup.html'), frameId: 0 },
        runtime
      ),
      true
    );
});

test('a cancelled access wait is not resumed by a later grant', async () => {
  const fake = fakeServerAccess();
  const { context, chrome, session } = harness();
  const access = context.ServerAccess.createServerAccess({
    chrome: fake.chrome,
  });
  const flow = context.ExtensionLoginFlow.createLoginFlow({
    chrome,
    access,
    getApiBase: () => 'https://sushe.test',
  });
  await flow.begin();
  assert.ok(
    session.loginAwaitingServerAccess.expiresAt <= Date.now() + 2 * 60 * 1000
  );
  await flow.cancelAccessWait();
  fake.granted.add('https://sushe.test/*');
  assert.equal((await flow.resumeAfterAccess()).resumed, false);
});
