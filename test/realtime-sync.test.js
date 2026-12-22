const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

function createFakeSocket() {
  const handlers = new Map();

  return {
    id: 'socket-test-1',
    io: {
      engine: {
        transport: {
          name: 'websocket',
        },
      },
    },
    emitted: [],
    on(event, handler) {
      const current = handlers.get(event) || [];
      current.push(handler);
      handlers.set(event, current);
      return this;
    },
    emit(event, payload) {
      this.emitted.push({ event, payload });
    },
    disconnect() {},
    connect() {},
    async trigger(event, payload) {
      const listeners = handlers.get(event) || [];
      for (const listener of listeners) {
        await listener(payload);
      }
    },
  };
}

describe('realtime-sync module', () => {
  let createRealtimeSync;

  beforeEach(async () => {
    const module = await import('../src/js/modules/realtime-sync.js');
    createRealtimeSync = module.createRealtimeSync;
  });

  it('sends subscriptions only while the socket is connected', async () => {
    const socket = createFakeSocket();
    const sync = createRealtimeSync({ ioFactory: () => socket });
    sync.connect();
    sync.subscribeToList('before');
    await socket.trigger('connect');
    sync.subscribeToList('active');
    sync.unsubscribeFromList('active');
    await socket.trigger('disconnect', 'transport close');
    sync.subscribeToList('after');
    assert.deepStrictEqual(socket.emitted, [
      { event: 'subscribe:list', payload: 'active' },
      { event: 'unsubscribe:list', payload: 'active' },
    ]);
    sync.disconnect();
    assert.strictEqual(sync.getSocket(), null);
  });

  it('notifies open lists to recheck lock schedules after an admin change', async () => {
    const { stateEvents } = await import('../src/js/modules/state-events.js');
    const socket = createFakeSocket();
    let notifications = 0;
    const unsubscribe = stateEvents.subscribe(
      'year-locks',
      () => notifications++
    );
    try {
      createRealtimeSync({ ioFactory: () => socket }).connect();
      await socket.trigger('year-locks:updated');
      assert.strictEqual(notifications, 1);
    } finally {
      unsubscribe();
    }
  });

  it('refreshes current list on list:updated when listId matches', async () => {
    const fakeSocket = createFakeSocket();
    const refreshCalls = [];
    const navCalls = [];
    const toasts = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      refreshListData: async (listId) => {
        refreshCalls.push(listId);
        return { wasLocalSave: false };
      },
      refreshListNav: () => navCalls.push('called'),
      showToast: (...args) => toasts.push(args),
    });

    sync.connect();
    await fakeSocket.trigger('list:updated', {
      listId: 'list-1',
      updatedAt: new Date().toISOString(),
    });

    assert.deepStrictEqual(refreshCalls, ['list-1']);
    assert.deepStrictEqual(navCalls, []);
    assert.deepStrictEqual(toasts, [
      ['List updated from another device', 'info'],
    ]);
  });

  it('refreshes sidebar for list:updated when another list changes', async () => {
    const fakeSocket = createFakeSocket();
    const refreshCalls = [];
    const navCalls = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      refreshListData: async (listId) => {
        refreshCalls.push(listId);
      },
      refreshListNav: () => navCalls.push('called'),
      showToast: () => {},
    });

    sync.connect();
    await fakeSocket.trigger('list:updated', {
      listId: 'list-2',
      updatedAt: new Date().toISOString(),
    });

    assert.deepStrictEqual(refreshCalls, []);
    assert.deepStrictEqual(navCalls, ['called']);
  });

  it('ignores list:reordered payloads that do not include listId', async () => {
    const fakeSocket = createFakeSocket();
    const refreshCalls = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      refreshListData: async (listId) => {
        refreshCalls.push(listId);
      },
    });

    sync.connect();
    await fakeSocket.trigger('list:reordered', {
      listName: 'list-1',
      order: ['a', 'b'],
    });

    assert.deepStrictEqual(refreshCalls, []);
  });

  it('refreshes current list on list:reordered when listId matches', async () => {
    const fakeSocket = createFakeSocket();
    const refreshCalls = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      refreshListData: async (listId) => {
        refreshCalls.push(listId);
      },
    });

    sync.connect();
    await fakeSocket.trigger('list:reordered', {
      listId: 'list-1',
      order: ['a', 'b'],
      reorderedAt: new Date().toISOString(),
    });

    assert.deepStrictEqual(refreshCalls, ['list-1']);
  });

  it('refreshes a reordered main list supplying ranks to another list', async () => {
    const socket = createFakeSocket();
    const calls = [];
    const sync = createRealtimeSync({
      ioFactory: () => socket,
      getCurrentList: () => 'other',
      isMainList: (id) => id === 'main',
      getListData: () => [{ album_id: 'a' }],
      refreshListData: async (id) => calls.push(id),
    });
    sync.connect();
    await socket.trigger('list:reordered', { listId: 'unrelated' });
    await socket.trigger('list:reordered', { listId: 'main' });
    assert.deepStrictEqual(calls, ['main']);
  });

  it('rebuilds current list display on list:main-changed using listId', async () => {
    const fakeSocket = createFakeSocket();
    const displayCalls = [];
    const navCalls = [];
    const albums = [{ album_id: 'album-1' }];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      getListData: () => albums,
      refreshListNav: () => navCalls.push('called'),
      displayAlbums: (data, options) => displayCalls.push([data, options]),
    });

    sync.connect();
    await fakeSocket.trigger('list:main-changed', {
      listId: 'list-1',
      isMain: true,
      changedAt: new Date().toISOString(),
    });

    assert.deepStrictEqual(navCalls, ['called']);
    assert.deepStrictEqual(displayCalls, [
      [albums, { forceFullRebuild: true }],
    ]);
  });

  it('renders demotion after metadata arrives and ignores a rename after navigating away', async () => {
    const socket = createFakeSocket();
    let active = 'first';
    let main = true;
    const renders = [];
    const sync = createRealtimeSync({
      ioFactory: () => socket,
      getCurrentList: () => active,
      getListData: () => [],
      refreshListNav: async () => {
        await Promise.resolve();
        main = false;
        return true;
      },
      displayAlbums: () => renders.push({ active, main }),
    });
    sync.connect();
    await socket.trigger('list:main-changed', { listId: 'second' });
    const renamed = socket.trigger('list:renamed', {
      listId: 'first',
      newName: 'New',
    });
    active = 'second';
    await renamed;
    assert.deepStrictEqual(renders, [{ active: 'first', main: false }]);
  });

  it('ignores list:created events without canonical listId', async () => {
    const fakeSocket = createFakeSocket();
    const navCalls = [];
    const toasts = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      refreshListNav: () => navCalls.push('called'),
      showToast: (...args) => toasts.push(args),
      logger: { warn: () => {} },
    });

    sync.connect();
    await fakeSocket.trigger('list:created', {
      listName: 'Missing ID',
    });

    assert.deepStrictEqual(navCalls, []);
    assert.deepStrictEqual(toasts, []);
  });

  it('registers list listeners once across reconnect events', async () => {
    const fakeSocket = createFakeSocket();
    const refreshCalls = [];

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      getCurrentList: () => 'list-1',
      refreshListData: async (listId) => {
        refreshCalls.push(listId);
      },
      logger: { debug: () => {}, warn: () => {}, error: () => {} },
      debug: true,
    });

    sync.connect();
    await fakeSocket.trigger('connect');
    await fakeSocket.trigger('list:updated', {
      listId: 'list-1',
      updatedAt: new Date().toISOString(),
    });

    assert.deepStrictEqual(refreshCalls, ['list-1', 'list-1']);
  });

  it('forwards album availability, metadata, and taxonomy socket events', async () => {
    const fakeSocket = createFakeSocket();
    const availabilityEvents = [];
    const taxonomyEvents = [];
    const metadataEvents = [];
    const availabilityPayload = {
      albumId: 'album-1',
      availability: ['spotify'],
      availabilityLinks: [],
    };
    const taxonomyPayload = {
      albumId: 'album-1',
      taxonomyUpdatedAt: '2026-08-17T12:00:00.000Z',
    };
    const metadataPayload = {
      albumId: 'album-1',
      patch: { country: 'Norway' },
    };
    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      onAlbumAvailabilityUpdated: async (data) => availabilityEvents.push(data),
      onAlbumMetadataUpdated: async (data) => metadataEvents.push(data),
      onAlbumTaxonomyUpdated: async (data) => taxonomyEvents.push(data),
    });

    sync.connect();
    await fakeSocket.trigger('album:availability-updated', availabilityPayload);
    await fakeSocket.trigger('album:metadata-updated', metadataPayload);
    await fakeSocket.trigger('album:taxonomy-updated', taxonomyPayload);

    assert.deepStrictEqual(availabilityEvents, [availabilityPayload]);
    assert.deepStrictEqual(metadataEvents, [metadataPayload]);
    assert.deepStrictEqual(taxonomyEvents, [taxonomyPayload]);
  });

  it('redirects to logout when session is invalidated by server event', async () => {
    const fakeSocket = createFakeSocket();
    const toasts = [];
    const timeoutCalls = [];
    const win = {
      location: {
        href: '',
      },
    };

    const sync = createRealtimeSync({
      ioFactory: () => fakeSocket,
      showToast: (...args) => toasts.push(args),
      win,
      setTimeoutFn: (fn, delay) => {
        timeoutCalls.push(delay);
        fn();
      },
    });

    sync.connect();
    await fakeSocket.trigger('session:invalidated', {
      message: 'Database restore completed. Please sign in again.',
    });

    assert.deepStrictEqual(toasts, []);
    assert.strictEqual(timeoutCalls[0], 2600);
    assert.strictEqual(win.location.href, '/logout');
  });
});
