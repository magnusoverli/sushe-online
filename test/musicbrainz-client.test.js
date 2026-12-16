const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

let client;
before(async () => {
  client = await import('../src/js/modules/musicbrainz-client.js');
});

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
  };
}

function create(fetchImpl) {
  const waits = [];
  const mb = client.createMusicBrainzClient({
    fetchImpl,
    wait: async (ms) => {
      waits.push(ms);
    },
  });
  return { mb, waits };
}

describe('MusicBrainz browser client', () => {
  it('builds the proxy URL and exposes provider freshness without new fields', async () => {
    const urls = [];
    const { mb } = create(async (url) => {
      urls.push(url);
      return jsonResponse(
        { artists: [] },
        { headers: { 'X-Provider-Cache': 'HIT' } }
      );
    });
    const data = await mb.fetchJson('artist/?query=a b', 'high');
    assert.equal(
      urls[0],
      '/api/proxy/musicbrainz?endpoint=artist%2F%3Fquery%3Da%20b&priority=high'
    );
    assert.equal(data._providerCache, 'HIT');
    assert.deepEqual(Object.keys(data), ['artists']);
  });

  it('retries once when the connection drops, then succeeds', async () => {
    let calls = 0;
    const { mb, waits } = create(async () => {
      calls++;
      if (calls === 1) throw new TypeError('Load failed');
      return jsonResponse({ artists: [] });
    });
    assert.deepEqual(await mb.fetchJson('artist'), { artists: [] });
    assert.equal(calls, 2);
    assert.equal(waits.length, 1);
  });

  it('reports a second dropped connection as a network failure', async () => {
    let calls = 0;
    const { mb } = create(async () => {
      calls++;
      throw new TypeError('Load failed');
    });
    await assert.rejects(mb.fetchJson('artist'), (error) => {
      assert.equal(error.kind, client.FAILURE_KINDS.NETWORK);
      assert.match(error.message, /Couldn't reach SuShe/);
      return true;
    });
    assert.equal(calls, 2);
  });

  it('never retries an abort or a non-network error', async () => {
    for (const thrown of [
      new DOMException('Aborted', 'AbortError'),
      new Error('Something else'),
    ]) {
      let calls = 0;
      const { mb } = create(async () => {
        calls++;
        throw thrown;
      });
      await assert.rejects(mb.fetchJson('artist'), (error) => error === thrown);
      assert.equal(calls, 1);
    }
  });

  it('turns proxy failures into kinds with their own message', async () => {
    const cases = [
      [503, { code: 'PROVIDER_BUSY' }, 'BUSY', /busy/],
      [429, {}, 'BUSY', /busy/],
      [504, { code: 'PROVIDER_TIMEOUT' }, 'TIMEOUT', /too long/],
      [502, { code: 'PROVIDER_UNREACHABLE' }, 'UNAVAILABLE', /answering/],
      [400, {}, 'BAD_QUERY', /couldn't handle that search/],
      [401, {}, 'SESSION', /session has expired/],
      [500, {}, 'UNAVAILABLE', /answering/],
    ];
    for (const [status, body, kind, message] of cases) {
      const { mb } = create(async () => jsonResponse(body, { status }));
      await assert.rejects(mb.fetchJson('artist'), (error) => {
        assert.ok(error instanceof client.ProviderRequestError);
        assert.equal(error.kind, client.FAILURE_KINDS[kind], `${status}`);
        assert.equal(error.status, status);
        assert.match(client.providerFailureMessage(error), message);
        return true;
      });
    }
  });

  it('treats logical errors and unreadable bodies as failures, not results', async () => {
    for (const response of [
      jsonResponse({ error: 'Busy', artists: [] }),
      jsonResponse(null),
      {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      },
    ]) {
      const { mb } = create(async () => response);
      await assert.rejects(mb.fetchJson('artist'), {
        kind: client.FAILURE_KINDS.UNAVAILABLE,
      });
    }
  });

  it('gives a generic message for errors it did not raise', () => {
    assert.match(
      client.providerFailureMessage(new Error('x')),
      /isn't answering properly/
    );
  });
});
