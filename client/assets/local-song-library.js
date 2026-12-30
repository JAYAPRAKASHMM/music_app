(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicJPLocalSongLibrary = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  class LocalSongLibraryCache {
    constructor(loadSongs, ttlMs = 30000, now = () => Date.now()) {
      this.loadSongs = loadSongs;
      this.ttlMs = ttlMs;
      this.now = now;
      this.items = null;
      this.loadedAt = 0;
      this.pending = null;
      this.generation = 0;
      this.lastLookup = { source: 'empty', elapsedMs: 0 };
    }

    async get({ refresh = false } = {}) {
      if (!refresh && this.items !== null && this.now() - this.loadedAt < this.ttlMs) {
        this.lastLookup = { source: 'cache', elapsedMs: 0 };
        return this.items;
      }
      if (this.pending) {
        const items = await this.pending;
        this.lastLookup = { source: 'shared scan', elapsedMs: 0 };
        return items;
      }

      const generation = this.generation;
      const startedAt = this.now();
      const scan = Promise.resolve().then(() => this.loadSongs()).then((items) => {
        const songs = Array.isArray(items) ? items : [];
        if (generation === this.generation) {
          this.items = songs;
          this.loadedAt = this.now();
        }
        this.lastLookup = { source: 'MediaStore', elapsedMs: Math.max(0, this.now() - startedAt) };
        return songs;
      });
      this.pending = scan;
      try {
        return await scan;
      } finally {
        if (this.pending === scan) this.pending = null;
      }
    }

    invalidate() {
      this.generation += 1;
      this.items = null;
      this.loadedAt = 0;
      this.pending = null;
    }
  }

  return { LocalSongLibraryCache };
});
