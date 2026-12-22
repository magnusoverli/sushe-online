const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { invalidateSharedViews } = require('../services/view-invalidation');
const request = require('supertest');

// Mock logger to avoid file operations
const mockLogger = {
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {},
};

// Mock the logger module before requiring response-cache
require.cache[require.resolve('../utils/logger')] = {
  exports: mockLogger,
};

const {
  ResponseCache,
  responseCache,
  cacheConfigs,
} = require('../middleware/response-cache');

// CRITICAL: Stop the global cache's interval timer immediately to prevent hanging
responseCache.shutdown();

/**
 * Helper to create a cache instance for testing.
 * Immediately clears the cleanup timer to prevent test hangs.
 */
function createTestCache(options = {}) {
  const cache = new ResponseCache(options);
  // Clear the interval timer immediately - we'll call cleanup manually in tests
  if (cache.cleanupTimer) {
    clearInterval(cache.cleanupTimer);
    cache.cleanupTimer = null;
  }
  return cache;
}

test.describe('ResponseCache Class', () => {
  test.describe('Basic Cache Operations', () => {
    test('should store and retrieve cached data', () => {
      const cache = createTestCache({ defaultTTL: 60000 });

      cache.set('test-key', { data: 'test-value' });
      const result = cache.get('test-key');

      assert.ok(result);
      assert.deepStrictEqual(result.data, { data: 'test-value' });
    });

    test('should return null for non-existent keys', () => {
      const cache = createTestCache();
      const result = cache.get('non-existent-key');
      assert.strictEqual(result, null);
    });

    test('should respect TTL and expire entries', async () => {
      const cache = createTestCache({ defaultTTL: 50 });

      cache.set('expire-key', { data: 'test' });

      // Should exist immediately
      let result = cache.get('expire-key');
      assert.ok(result);

      // Wait for expiration
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Should be expired now (get() checks expiry and removes)
      result = cache.get('expire-key');
      assert.strictEqual(result, null);
    });

    test('should use custom TTL when provided', async () => {
      const cache = createTestCache({ defaultTTL: 10000 });

      // Set with short custom TTL
      cache.set('custom-ttl-key', { data: 'test' }, 50);

      // Wait for custom TTL to expire
      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = cache.get('custom-ttl-key');
      assert.strictEqual(result, null);
    });

    test('should clear all cached entries', () => {
      const cache = createTestCache();

      cache.set('key1', { data: '1' });
      cache.set('key2', { data: '2' });
      cache.set('key3', { data: '3' });

      cache.clear();

      assert.strictEqual(cache.get('key1'), null);
      assert.strictEqual(cache.get('key2'), null);
      assert.strictEqual(cache.get('key3'), null);
    });
  });

  test.describe('Cache Size Management', () => {
    test('a write publishes only the final post-eviction size', (t) => {
      const cache = createTestCache({ maxSize: 1 });
      cache.set('old', 'old');
      const sizes = [];
      t.mock.method(cache, 'updateMetrics', () =>
        sizes.push([cache.totalBytes, cache.cache.size])
      );
      cache.set('new', '♫');
      assert.deepStrictEqual(sizes, [
        [Buffer.byteLength(JSON.stringify('♫')), 1],
      ]);
    });

    test('should enforce max size limit during cleanup', () => {
      const cache = createTestCache({ maxSize: 3 });

      // Add 4 entries (exceeding max)
      cache.set('key1', { data: '1' });
      cache.set('key2', { data: '2' });
      cache.set('key3', { data: '3' });
      cache.set('key4', { data: '4' });

      // Manually trigger cleanup
      cache.cleanup();

      // Cache size should be at or below max
      assert.ok(cache.cache.size <= 3);
    });

    test('should remove oldest entries when exceeding max size', () => {
      const cache = createTestCache({ maxSize: 2 });

      // Add entries
      cache.set('oldest', { data: '1' });
      cache.set('middle', { data: '2' });
      cache.set('newest', { data: '3' });

      cache.cleanup();

      // Oldest should be removed, newest should remain
      assert.strictEqual(cache.get('oldest'), null);
      assert.ok(cache.get('newest'));
    });

    test('should honor a zero byte limit', () => {
      const cache = createTestCache({ maxBytes: 0 });

      assert.strictEqual(cache.set('key', { data: 'value' }), false);
      assert.strictEqual(cache.get('key'), null);
      assert.strictEqual(cache.getStats().maxBytes, 0);
    });
  });

  test.describe('Cleanup Operations', () => {
    test('live writes wait until the earliest TTL has passed before scanning', (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: 1000 });
      const cache = createTestCache();
      cache.set('long', true, 100);
      const entry = cache.get('long');
      const deadline = entry.expiresAt;
      const readDeadline = t.mock.fn(() => deadline);
      Object.defineProperty(entry, 'expiresAt', { get: readDeadline });

      cache.set('short', true, 5);
      t.mock.timers.tick(5);
      cache.set('medium', true, 20);
      assert.strictEqual(cache.getStats().size, 3);
      assert.strictEqual(readDeadline.mock.callCount(), 0);

      t.mock.timers.tick(1);
      cache.set('new', true);
      assert.strictEqual(cache.getStats().size, 3);
      assert.strictEqual(cache.get('short'), null);
      assert.ok(readDeadline.mock.callCount() > 0);
      readDeadline.mock.resetCalls();
      cache.set('another', true);
      assert.strictEqual(readDeadline.mock.callCount(), 0);

      t.mock.timers.tick(20);
      cache.cleanup();
      assert.strictEqual(cache.getStats().size, 3);
      assert.strictEqual(cache.get('medium'), null);
    });

    test('expiration precedes byte trimming and preserves recency across replacements', (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: 1000 });
      const cache = createTestCache({ maxBytes: 9 });
      cache.set('a', 'a', 1);
      cache.set('b', 'b', 50);
      cache.set('a', 'a', 50);
      cache.set('short', 'x', 2);
      t.mock.timers.tick(2);
      cache.cleanup();
      assert.strictEqual(cache.getStats().totalBytes, 9);
      assert.ok(cache.get('b'));

      t.mock.timers.tick(1);
      cache.set('c', 'c');
      assert.strictEqual(cache.getStats().totalBytes, 9);
      assert.ok(cache.get('a'));
      cache.set('d', '♫');
      assert.strictEqual(cache.getStats().totalBytes, 8);
      assert.strictEqual(cache.get('b'), null);
      assert.strictEqual(cache.get('c'), null);
      assert.strictEqual(cache.get('a').data, 'a');
      assert.strictEqual(cache.get('d').data, '♫');
    });

    test('should remove expired entries during cleanup', async () => {
      const cache = createTestCache({ defaultTTL: 50 });

      cache.set('expire1', { data: '1' });
      cache.set('expire2', { data: '2' });
      cache.set('long-lived', { data: '3' }, 10000);

      // Wait for first two to expire
      await new Promise((resolve) => setTimeout(resolve, 100));

      cache.cleanup();

      assert.strictEqual(cache.get('expire1'), null);
      assert.strictEqual(cache.get('expire2'), null);
      assert.ok(cache.get('long-lived'));
    });

    test('should stop cleanup timer on shutdown', () => {
      const cache = new ResponseCache({ cleanupInterval: 1000 });

      assert.ok(cache.cleanupTimer);

      cache.shutdown();

      assert.strictEqual(cache.cleanupTimer, undefined);
      assert.strictEqual(cache.cache.size, 0);
    });
  });

  test.describe('Cache Invalidation', () => {
    test('a merge clears both shared views in one pass and blocks stale refills even on a miss', () => {
      const cache = createTestCache();
      const shared = [
        'GET:/api/community/2026:user1',
        'GET:/api/recommendations/2026:user2',
        'GET:/api/search?q=GET:/api/recommendations/:user3',
      ];
      const personal = 'GET:/api/lists/1:user1';
      for (const key of [...shared, personal]) cache.set(key, { key });

      const version = cache.invalidationVersion;
      invalidateSharedViews(cache);
      assert.strictEqual(cache.invalidationVersion, version + 1);
      for (const key of shared) assert.strictEqual(cache.get(key), null);
      assert.deepStrictEqual(cache.get(personal).data, { key: personal });

      const invalidationVersion = cache.invalidationVersion;
      invalidateSharedViews(cache);
      assert.strictEqual(
        cache.set(shared[0], {}, undefined, { invalidationVersion }),
        false
      );
    });

    test('should invalidate entries matching a pattern', () => {
      const cache = createTestCache();

      cache.set('GET:/api/lists/1:user123', { data: 'list1' });
      cache.set('GET:/api/lists/2:user123', { data: 'list2' });
      cache.set('GET:/api/albums:user123', { data: 'albums' });

      cache.invalidate('/api/lists');

      assert.strictEqual(cache.get('GET:/api/lists/1:user123'), null);
      assert.strictEqual(cache.get('GET:/api/lists/2:user123'), null);
      assert.ok(cache.get('GET:/api/albums:user123')); // Different pattern
    });

    test('should invalidate by user ID pattern', () => {
      const cache = createTestCache();

      cache.set('GET:/api/data:user123', { data: 'data1' });
      cache.set('GET:/api/other:user123', { data: 'data2' });
      cache.set('GET:/api/data:user456', { data: 'data3' });

      cache.invalidate('user123');

      assert.strictEqual(cache.get('GET:/api/data:user123'), null);
      assert.strictEqual(cache.get('GET:/api/other:user123'), null);
      assert.ok(cache.get('GET:/api/data:user456')); // Different user
    });

    test('should not refill from a response started before invalidation', () => {
      const cache = createTestCache();
      const requestVersion = cache.invalidationVersion;

      cache.invalidate('user123');
      const stored = cache.set(
        'GET:/api/data:user123',
        { data: 'stale' },
        undefined,
        { invalidationVersion: requestVersion }
      );

      assert.strictEqual(stored, false);
      assert.strictEqual(cache.get('GET:/api/data:user123'), null);
    });
  });

  test.describe('Key Generation', () => {
    test('should generate unique keys based on method, URL, and user', () => {
      const cache = createTestCache();

      const req1 = {
        method: 'GET',
        originalUrl: '/api/lists',
        user: { _id: 'user123' },
      };

      const req2 = {
        method: 'GET',
        originalUrl: '/api/lists',
        user: { _id: 'user456' },
      };

      const req3 = {
        method: 'POST',
        originalUrl: '/api/lists',
        user: { _id: 'user123' },
      };

      const key1 = cache.generateKey(req1);
      const key2 = cache.generateKey(req2);
      const key3 = cache.generateKey(req3);

      assert.notStrictEqual(key1, key2); // Different users
      assert.notStrictEqual(key1, key3); // Different methods
    });

    test('should handle anonymous users', () => {
      const cache = createTestCache();

      const req = {
        method: 'GET',
        originalUrl: '/api/public',
        // No user property
      };

      const key = cache.generateKey(req);
      assert.ok(key.includes('anonymous'));
    });

    test('should include full URL in key', () => {
      const cache = createTestCache();

      const req = {
        method: 'GET',
        originalUrl: '/api/lists?filter=active',
        user: { _id: 'user1' },
      };

      const key = cache.generateKey(req);
      assert.ok(key.includes('/api/lists?filter=active'));
    });
  });

  test.describe('Security - User Isolation', () => {
    test('should prevent cache poisoning between users', () => {
      const cache = createTestCache();

      // User 1 caches data
      const user1Req = {
        method: 'GET',
        originalUrl: '/api/sensitive',
        user: { _id: 'user1' },
      };
      const key1 = cache.generateKey(user1Req);
      cache.set(key1, { secret: 'user1-data' });

      // User 2 should NOT get user1's data
      const user2Req = {
        method: 'GET',
        originalUrl: '/api/sensitive',
        user: { _id: 'user2' },
      };
      const key2 = cache.generateKey(user2Req);
      const user2Data = cache.get(key2);

      assert.strictEqual(user2Data, null);
      assert.notStrictEqual(key1, key2);
    });

    test('should isolate cache by user ID in key', () => {
      const cache = createTestCache();

      cache.set('GET:/api/data:alice', { data: 'alice-data' });
      cache.set('GET:/api/data:bob', { data: 'bob-data' });

      const aliceData = cache.get('GET:/api/data:alice');
      const bobData = cache.get('GET:/api/data:bob');

      assert.strictEqual(aliceData.data.data, 'alice-data');
      assert.strictEqual(bobData.data.data, 'bob-data');
      assert.notDeepStrictEqual(aliceData, bobData);
    });
  });

  test.describe('Memory Management', () => {
    test('should not grow beyond max size after cleanup', () => {
      const cache = createTestCache({ maxSize: 100 });

      // Add many entries
      for (let i = 0; i < 200; i++) {
        cache.set(`key-${i}`, { data: `value-${i}` });
      }

      cache.cleanup();

      // Should enforce max size
      assert.ok(cache.cache.size <= 100);
    });

    test('should handle rapid cache writes without issues', () => {
      const cache = createTestCache();

      // Rapid writes
      for (let i = 0; i < 1000; i++) {
        cache.set(`rapid-${i}`, { data: i });
      }

      // Should still be functional
      const result = cache.get('rapid-500');
      assert.ok(result);
      assert.strictEqual(result.data.data, 500);
    });
  });

  test.describe('Cache Data Integrity', () => {
    test('should store exact data without mutation', () => {
      const cache = createTestCache();

      const originalData = { complex: { nested: { value: 123 } } };
      cache.set('test-key', originalData);

      const retrieved = cache.get('test-key');

      assert.deepStrictEqual(retrieved.data, originalData);
    });

    test('should handle null values', () => {
      const cache = createTestCache();

      cache.set('null-value', null);

      const nullResult = cache.get('null-value');

      assert.ok(nullResult); // Entry exists
      assert.strictEqual(nullResult.data, null);
    });

    test('should handle various data types', () => {
      const cache = createTestCache();

      cache.set('string', 'test-string');
      cache.set('number', 42);
      cache.set('boolean', true);
      cache.set('array', [1, 2, 3]);
      cache.set('object', { key: 'value' });

      assert.strictEqual(cache.get('string').data, 'test-string');
      assert.strictEqual(cache.get('number').data, 42);
      assert.strictEqual(cache.get('boolean').data, true);
      assert.deepStrictEqual(cache.get('array').data, [1, 2, 3]);
      assert.deepStrictEqual(cache.get('object').data, { key: 'value' });
    });

    test('should store entry metadata correctly', () => {
      const cache = createTestCache({ defaultTTL: 5000 });
      const before = Date.now();

      cache.set('meta-test', { value: 'test' });

      const after = Date.now();
      const entry = cache.get('meta-test');

      assert.ok(entry.createdAt >= before);
      assert.ok(entry.createdAt <= after);
      assert.ok(entry.expiresAt > entry.createdAt);
      assert.ok(entry.expiresAt <= after + 5000);
    });
  });
});

test.describe('Cache Middleware', () => {
  // Clear the global cache before each test
  test.beforeEach(() => {
    responseCache.clear();
  });

  test.describe('cacheConfigs.static', () => {
    test('should cache GET requests for authenticated users on /api/ paths', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/data',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/data';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          callCount++;
          res.json({ data: 'test', count: callCount });
        }
      );

      // First request - cache miss
      const res1 = await request(app).get('/api/data');
      assert.strictEqual(res1.status, 200);
      assert.strictEqual(res1.body.count, 1);
      assert.strictEqual(res1.headers['x-cache'], 'MISS');

      // Second request - cache hit
      const res2 = await request(app).get('/api/data');
      assert.strictEqual(res2.status, 200);
      assert.strictEqual(res2.body.count, 1); // Same count = cached
      assert.strictEqual(res2.headers['x-cache'], 'HIT');
    });

    test('should not cache requests for unauthenticated users', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/data',
        (req, res, next) => {
          // No user set - unauthenticated
          req.path = '/api/data';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          callCount++;
          res.json({ data: 'test', count: callCount });
        }
      );

      // Both requests should hit handler (no caching)
      await request(app).get('/api/data');
      const res2 = await request(app).get('/api/data');
      assert.strictEqual(res2.body.count, 2);
    });

    test('should not cache non-API paths', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/other/path',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/other/path';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          callCount++;
          res.json({ data: 'test', count: callCount });
        }
      );

      await request(app).get('/other/path');
      const res2 = await request(app).get('/other/path');
      assert.strictEqual(res2.body.count, 2); // Not cached
    });
  });

  test.describe('cacheConfigs.userSpecific', () => {
    test('should cache GET requests for /api/lists paths', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/lists',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/lists';
          next();
        },
        cacheConfigs.userSpecific,
        (req, res) => {
          callCount++;
          res.json({ lists: ['a', 'b'], count: callCount });
        }
      );

      const res1 = await request(app).get('/api/lists');
      assert.strictEqual(res1.body.count, 1);
      assert.strictEqual(res1.headers['x-cache'], 'MISS');

      const res2 = await request(app).get('/api/lists');
      assert.strictEqual(res2.body.count, 1); // Cached
      assert.strictEqual(res2.headers['x-cache'], 'HIT');
    });

    test('should not cache non-lists API paths', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/users',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/users';
          next();
        },
        cacheConfigs.userSpecific,
        (req, res) => {
          callCount++;
          res.json({ count: callCount });
        }
      );

      await request(app).get('/api/users');
      const res2 = await request(app).get('/api/users');
      assert.strictEqual(res2.body.count, 2); // Not cached
    });

    test('should not cache selected-list app bootstrap requests', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/app-bootstrap',
        (req, _res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/app-bootstrap';
          next();
        },
        cacheConfigs.userSpecific,
        (_req, res) => {
          callCount++;
          res.json({ count: callCount });
        }
      );

      const res1 = await request(app).get(
        '/api/app-bootstrap?selectedListId=list-1'
      );
      assert.strictEqual(res1.body.count, 1);
      assert.strictEqual(res1.headers['x-cache'], undefined);

      const res2 = await request(app).get(
        '/api/app-bootstrap?selectedListId=list-1'
      );
      assert.strictEqual(res2.body.count, 2);
      assert.strictEqual(res2.headers['x-cache'], undefined);
    });
  });

  test.describe('cacheConfigs.public', () => {
    test('should cache /api/proxy/ requests with public key', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/proxy/test',
        (req, res, next) => {
          req.path = '/api/proxy/test';
          next();
        },
        cacheConfigs.public,
        (req, res) => {
          callCount++;
          res.json({ data: 'proxied', count: callCount });
        }
      );

      const res1 = await request(app).get('/api/proxy/test');
      assert.strictEqual(res1.body.count, 1);

      const res2 = await request(app).get('/api/proxy/test');
      assert.strictEqual(res2.body.count, 1); // Cached
    });
  });

  test.describe('cacheConfigs.images', () => {
    test('should cache /api/proxy/image requests by URL', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/proxy/image',
        (req, res, next) => {
          req.path = '/api/proxy/image';
          next();
        },
        cacheConfigs.images,
        (req, res) => {
          callCount++;
          res.json({ image: 'data', count: callCount });
        }
      );

      const res1 = await request(app).get(
        '/api/proxy/image?url=http://example.com/img.jpg'
      );
      assert.strictEqual(res1.body.count, 1);

      const res2 = await request(app).get(
        '/api/proxy/image?url=http://example.com/img.jpg'
      );
      assert.strictEqual(res2.body.count, 1); // Cached by URL
    });

    test('should cache different URLs separately', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/proxy/image',
        (req, res, next) => {
          req.path = '/api/proxy/image';
          next();
        },
        cacheConfigs.images,
        (req, res) => {
          callCount++;
          res.json({ url: req.query.url, count: callCount });
        }
      );

      await request(app).get('/api/proxy/image?url=http://example.com/a.jpg');
      await request(app).get('/api/proxy/image?url=http://example.com/b.jpg');

      // Both should have been called (different URLs)
      assert.strictEqual(callCount, 2);
    });

    test('should not cache non-image paths', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/other',
        (req, res, next) => {
          req.path = '/api/other';
          next();
        },
        cacheConfigs.images,
        (req, res) => {
          callCount++;
          res.json({ count: callCount });
        }
      );

      await request(app).get('/api/other');
      await request(app).get('/api/other');
      assert.strictEqual(callCount, 2); // Not cached
    });
  });

  test.describe('Middleware behavior', () => {
    test('a miss serializes once and both responses match Express JSON and validators', async (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: 1000 });
      const app = express();
      app.set('json escape', true);
      app.set('json spaces', 2);
      app.set('json replacer', (key, value) =>
        key === 'omit' ? undefined : value
      );
      const value = { title: '♫ <A&B>', omit: true };
      const toJSON = t.mock.fn(() => {
        t.mock.timers.tick(50);
        return value;
      });
      const send = (res, data) =>
        res
          .set('X-List-Revision', '17')
          .type('application/vnd.test+json')
          .json(data);
      app.get('/control', (_req, res) => send(res, value));
      app.get('/api/proxy/test', cacheConfigs.public, (_req, res) =>
        send(res, { toJSON })
      );
      const control = await request(app).get('/control').expect(200);
      for (const state of ['MISS', 'HIT']) {
        const result = await request(app)
          .get('/api/proxy/test')
          .expect(200)
          .expect('X-Cache', state);
        assert.strictEqual(toJSON.mock.callCount(), 1);
        assert.strictEqual(result.text, control.text);
        assert.strictEqual(
          responseCache.get(result.headers['x-cache-key']).createdAt,
          1000
        );
        for (const name of [
          'content-type',
          'content-length',
          'etag',
          'x-list-revision',
        ])
          assert.strictEqual(result.headers[name], control.headers[name]);
      }
      await request(app)
        .get('/api/proxy/test')
        .set('If-None-Match', control.headers.etag)
        .expect(304)
        .expect('X-Cache', 'HIT')
        .expect('X-List-Revision', '17');
    });

    test('serialization errors leave the error response uncached and allow a retry', async () => {
      const app = express();
      let attempts = 0;
      app.get('/api/proxy/test', cacheConfigs.public, (_req, res) =>
        res.json(++attempts === 1 ? { value: 1n } : { value: 1 })
      );
      app.use((_err, _req, res, _next) => res.status(500).send('failed'));
      const error = await request(app)
        .get('/api/proxy/test')
        .expect(500, 'failed');
      assert.strictEqual(error.headers['x-cache'], undefined);
      await request(app)
        .get('/api/proxy/test')
        .expect('X-Cache', 'MISS')
        .expect(200, { value: 1 });
      assert.strictEqual(attempts, 2);
    });

    test('should skip caching for non-GET requests', async () => {
      const app = express();
      app.use(express.json());
      let callCount = 0;

      app.post(
        '/api/data',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/data';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          callCount++;
          res.json({ count: callCount });
        }
      );

      await request(app).post('/api/data').send({});
      await request(app).post('/api/data').send({});
      assert.strictEqual(callCount, 2); // POST not cached
    });

    test('should only cache successful responses (2xx)', async () => {
      const app = express();
      let callCount = 0;

      app.get(
        '/api/data',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/data';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          callCount++;
          if (callCount === 1) {
            res.status(500).json({ error: 'Server error' });
          } else {
            res.json({ data: 'success', count: callCount });
          }
        }
      );

      // First request fails
      const res1 = await request(app).get('/api/data');
      assert.strictEqual(res1.status, 500);

      // Second request succeeds (handler called again)
      const res2 = await request(app).get('/api/data');
      assert.strictEqual(res2.status, 200);
      assert.strictEqual(res2.body.count, 2);
    });

    test('should set X-Cache-Key header', async () => {
      const app = express();

      app.get(
        '/api/data',
        (req, res, next) => {
          req.user = { _id: 'user1' };
          req.path = '/api/data';
          next();
        },
        cacheConfigs.static,
        (req, res) => {
          res.json({ data: 'test' });
        }
      );

      const res = await request(app).get('/api/data');
      assert.ok(res.headers['x-cache-key']);
    });
  });
});
