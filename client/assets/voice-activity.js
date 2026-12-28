(function (root) {
  'use strict';
  const KEY = 'musicjp_voice_activity_v1';
  const RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter((entry) => entry && Number.isFinite(entry.at)) : [];
    } catch {
      return [];
    }
  }

  function prune(entries, now = Date.now()) {
    const cutoff = now - RETENTION_MS;
    return entries.filter((entry) => entry.at >= cutoff).slice(-300);
  }

  function record(type, message, now = Date.now()) {
    const date = new Date(now);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const entries = prune(read(), now);
    entries.push({ at: now, day, type: String(type || 'event'), message: String(message || '').slice(0, 180) });
    localStorage.setItem(KEY, JSON.stringify(prune(entries, now)));
  }

  function list(now = Date.now()) {
    const entries = prune(read(), now);
    localStorage.setItem(KEY, JSON.stringify(entries));
    return entries.slice().reverse();
  }

  function clear() { localStorage.removeItem(KEY); }

  root.MusicJPActivity = { record, list, clear, prune };
  if (typeof module === 'object' && module.exports) module.exports = root.MusicJPActivity;
})(typeof globalThis !== 'undefined' ? globalThis : this);
