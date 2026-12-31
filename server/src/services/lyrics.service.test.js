'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, scoreTrack, hasReadableLyrics, titleCandidates, getLyrics } = require('../services/lyrics.service');

test('normalizes punctuation and Latin diacritics for matching', () => {
  assert.equal(normalize('Bàtthà | Official Lyric Video'), 'battha');
});

test('preserves Tamil letters during normalization', () => {
  assert.equal(normalize('ஊரோட ஒத்த டான்'), 'ஊரோட ஒத்த டான்');
});

test('scores exact title and matching duration above weak candidates', () => {
  const exact = scoreTrack({ trackName: 'Ooroda Oththa Don', artistName: 'Sai Abhyankkar', duration: 225 }, 'Ooroda Oththa Don', 'Sai Abhyankkar', 225);
  const weak = scoreTrack({ trackName: 'Ooroda Don Remix', artistName: 'Unknown', duration: 400 }, 'Ooroda Oththa Don', 'Sai Abhyankkar', 225);
  assert.ok(exact > weak);
  assert.ok(exact >= 75);
});

test('penalizes a same-title result with a different credited artist without rejecting uploader metadata', () => {
  const candidate = { trackName: 'Test Song', artistName: 'Different Artist', duration: 180 };
  const mismatched = scoreTrack(candidate, 'Test Song', 'Expected Artist', 180);
  const matched = scoreTrack({ ...candidate, artistName: 'Expected Artist' }, 'Test Song', 'Expected Artist', 180);
  assert.ok(mismatched < matched);
});

test('rejects catalogue records containing only whitespace or timestamps', () => {
  assert.equal(hasReadableLyrics({ plainLyrics: '  ', syncedLyrics: '[00:12.34]   ' }), false);
});

test('accepts readable synced lyrics and instrumental records', () => {
  assert.equal(hasReadableLyrics({ syncedLyrics: '[00:12.34]Tamil lyric line' }), true);
  assert.equal(hasReadableLyrics({ instrumental: true }), true);
});

test('extracts useful title variants from uploader-formatted titles', () => {
  assert.deepEqual(titleCandidates('Chalmaar - Devi'), ['Chalmaar - Devi', 'Chalmaar']);
});

test('accepts only records with actual lyric content in broad-search results', () => {
  assert.equal(hasReadableLyrics({ plainLyrics: null, syncedLyrics: null, instrumental: false }), false);
  assert.equal(hasReadableLyrics({ plainLyrics: 'Tamil lyric text', syncedLyrics: null }), true);
});

test('LRCLIB ignores empty broad-search hits and selects a readable title match', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed);
    if (parsed.pathname.endsWith('/get')) return new Response('', { status: 404 });
    if (parsed.searchParams.has('track_name')) return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
    if (parsed.searchParams.get('q') === 'MusicJP regression fixture') {
      return new Response(JSON.stringify([{ trackName: 'MusicJP regression fixture', artistName: 'Unknown uploader', plainLyrics: '   ', syncedLyrics: null }, { trackName: 'MusicJP regression fixture', artistName: 'Fixture Artist', plainLyrics: 'Line one\\nLine two', syncedLyrics: '[00:01.00]Line one' }]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify([{ trackName: 'MusicJP regression fixture', artistName: 'Fixture Artist', plainLyrics: 'Line one\\nLine two', syncedLyrics: '[00:01.00]Line one' }]), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await getLyrics({ title: 'MusicJP regression fixture', artistName: '', durationSeconds: 0 });
    assert.equal(result.plainLyrics, 'Line one\\nLine two');
    assert.equal(result.syncedLyrics, '[00:01.00]Line one');
    assert.equal(result.source, 'LRCLIB');
    assert.ok(calls.some(url => url.searchParams.get('q') === 'MusicJP regression fixture'));
  } finally {
    global.fetch = originalFetch;
  }
});

test('artist/uploader mismatch does not reject an exact title candidate outright', () => {
  const score = scoreTrack({ trackName: 'Chalmaar', artistName: 'Vels', duration: 323 }, 'Chalmaar', 'Vels • JP likes this song', 323);
  assert.ok(score >= 55);
});
