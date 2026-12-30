'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LocalSongLibraryCache } = require('./local-song-library');

test('local song index is reused within its TTL and refreshed when requested', async () => {
  let now = 1000;
  let scans = 0;
  const cache = new LocalSongLibraryCache(async () => [{ id: ++scans }], 30000, () => now);
  assert.deepEqual(await cache.get(), [{ id: 1 }]);
  assert.equal(cache.lastLookup.source, 'MediaStore');
  assert.deepEqual(await cache.get(), [{ id: 1 }]);
  assert.equal(cache.lastLookup.source, 'cache');
  now += 30001;
  assert.deepEqual(await cache.get(), [{ id: 2 }]);
  assert.deepEqual(await cache.get({ refresh: true }), [{ id: 3 }]);
  assert.equal(scans, 3);
});

test('concurrent local song requests share one MediaStore scan', async () => {
  let scans = 0;
  let complete;
  const cache = new LocalSongLibraryCache(() => {
    scans += 1;
    return new Promise((resolve) => { complete = resolve; });
  });
  const first = cache.get();
  const second = cache.get();
  await Promise.resolve();
  complete([{ id: 'song' }]);
  assert.deepEqual(await first, [{ id: 'song' }]);
  assert.deepEqual(await second, [{ id: 'song' }]);
  assert.equal(scans, 1);
});

test('invalidating the local song index forces the next lookup to rescan', async () => {
  let scans = 0;
  const cache = new LocalSongLibraryCache(async () => [{ id: ++scans }]);
  assert.deepEqual(await cache.get(), [{ id: 1 }]);
  cache.invalidate();
  assert.deepEqual(await cache.get(), [{ id: 2 }]);
});
