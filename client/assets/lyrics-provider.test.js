'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const provider = require('./lyrics-provider');

test('extracts clean song titles from YouTube uploader titles', () => {
  assert.deepEqual(provider.titleCandidates('Ooroda Oththa Don - Lyric | Baththa | Vijay Sethupathi'), [
    'Ooroda Oththa Don - Lyric | Baththa | Vijay Sethupathi',
    'Ooroda Oththa Don'
  ]);
});

test('does not reject a strong title match because channel metadata differs', () => {
  const score = provider.scoreRecord(
    { trackName: 'Chalmaar', artistName: 'Sai Abhyankkar' },
    'Chalmaar',
    'Vels'
  );
  assert.ok(score >= 90);
});

test('rejects empty LRCLIB records and accepts readable lyrics', () => {
  assert.equal(provider.hasReadableLyrics({ plainLyrics: ' ', syncedLyrics: '[00:12.34] ' }), false);
  assert.equal(provider.hasReadableLyrics({ syncedLyrics: '[00:12.34]Tamil line' }), true);
});

test('searches native LRCLIB by clean title and returns actual lyrics', async () => {
  const urls = [];
  const fetchMock = async (url) => {
    urls.push(new URL(url));
    return new Response(JSON.stringify([
      { trackName: 'Ooroda Oththa Don', artistName: 'Sai Abhyankkar', duration: 225,
        plainLyrics: 'Line one\\nLine two', syncedLyrics: '[00:01.00]Line one' }
    ]), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await provider.find({
    title: 'Ooroda Oththa Don - Lyric | Baththa | Vijay Sethupathi',
    artistName: 'Think Music India',
    durationSeconds: 225
  }, fetchMock);
  assert.equal(result.source, 'LRCLIB');
  assert.equal(result.syncedLyrics, '[00:01.00]Line one');
  assert.ok(urls.some(url => url.searchParams.get('track_name') === 'Ooroda Oththa Don'));
});

test('returns null when catalogue only contains unrelated or empty matches', async () => {
  const result = await provider.find({ title: 'Unknown test song' }, async () =>
    new Response(JSON.stringify([{ trackName: 'Something Else', plainLyrics: 'Unrelated text' }]), {
      status: 200, headers: { 'content-type': 'application/json' }
    })
  );
  assert.equal(result, null);
});
