(function (root) {
  'use strict';

  const API = 'https://lrclib.net/api';
  const CLIENT_HEADER = { 'X-User-Agent': 'MusicJP/1.0 (https://github.com/JAYAPRAKASHMM/music_app)' };

  function normalize(value) {
    return String(value || '').normalize('NFC').toLocaleLowerCase()
      .replace(/\\b(official|audio|video|lyrics?|lyric video|4k|hd|full song)\\b/g, ' ')
      .replace(/\\[[^\\]]*\\]|\\([^)]*\\)/g, ' ')
      .replace(/[^\\p{L}\\p{N}\\p{M}]+/gu, ' ').replace(/\\s+/g, ' ').trim();
  }

  function titleCandidates(value) {
    const original = String(value || '').trim();
    const cleaned = original
      .replace(/\\s*[-|–—]\\s*(official\\s*)?(music\\s*)?(video|audio|lyrics?).*$/i, '')
      .replace(/\\s*\\((official\\s*)?(music\\s*)?(video|audio|lyrics?).*$/i, '')
      .replace(/\\s*\\[[^\\]]*(official|video|audio|lyrics?)[^\\]]*\\]/ig, '')
      .replace(/\\s*-\\s*4k\\b.*$/i, '').trim();
    const firstPart = cleaned.split(/\\s+(?:-|–|—|\\|)\\s+/)[0]?.trim();
    return [...new Set([original, cleaned, firstPart].filter(Boolean))].slice(0, 4);
  }

  function hasReadableLyrics(record) {
    if (record?.instrumental) return true;
    const plain = String(record?.plainLyrics || '').trim();
    const synced = String(record?.syncedLyrics || '').replace(/\\r/g, '')
      .replace(/\\[\\d{1,2}:\\d{2}(?:[.:]\\d{1,3})?\\]/g, '')
      .replace(/\\[[^\\]]+\\]/g, '').trim();
    return Boolean(plain || synced);
  }

  function scoreRecord(record, title, artist) {
    const wanted = normalize(title);
    const found = normalize(record?.trackName || record?.name);
    if (!wanted || !found) return -100;
    let score = 0;
    if (found === wanted) score = 100;
    else if (found.startsWith(wanted) || wanted.startsWith(found)) score = 78;
    else if (found.includes(wanted) || wanted.includes(found)) score = 68;
    else {
      const expected = new Set(wanted.split(' '));
      const actual = new Set(found.split(' '));
      const overlap = [...expected].filter(word => actual.has(word)).length / Math.max(expected.size, 1);
      score = overlap * 65;
    }
    const expectedArtist = normalize(artist);
    const actualArtist = normalize(record?.artistName);
    if (expectedArtist && actualArtist && expectedArtist === actualArtist) score += 8;
    // YouTube's channel/uploader is not reliably the recording artist. Never
    // discard an otherwise strong title match because those fields differ.
    else if (expectedArtist && actualArtist) score -= 8;
    return score;
  }

  async function find(song, fetchImpl = root.fetch.bind(root)) {
    const titles = titleCandidates(song?.title);
    if (!titles.length) return null;
    const candidates = [];
    const searched = new Set();

    for (const [index, title] of titles.entries()) {
      const params = new URLSearchParams({ track_name: title });
      const url = API + '/search?' + params.toString();
      if (searched.has(url)) continue;
      searched.add(url);
      const response = await fetchImpl(url, { headers: CLIENT_HEADER });
      if (response.status === 429) {
        const error = new Error('LRCLIB is rate-limiting requests. Please retry shortly.');
        error.code = 'PROVIDER_RATE_LIMIT';
        error.retryAfter = response.headers?.get?.('retry-after');
        throw error;
      }
      if (!response.ok) {
        if (response.status >= 500) throw new Error('LRCLIB is temporarily unavailable (HTTP ' + response.status + ').');
        continue;
      }
      const records = await response.json();
      if (Array.isArray(records)) {
        for (const record of records) {
          if (hasReadableLyrics(record)) candidates.push({ record, score: scoreRecord(record, title, song?.artistName || song?.artist) });
        }
      }
      // LRCLIB asks clients to avoid burst traffic. A short pause between
      // sequential catalogue queries prevents rapid request bursts.
      if (index < titles.length - 1) await new Promise(resolve => setTimeout(resolve, 220));
    }

    if (!candidates.length) {
      const query = titles[titles.length - 1];
      const response = await fetchImpl(API + '/search?' + new URLSearchParams({ q: query }), { headers: CLIENT_HEADER });
      if (response.status === 429) {
        const error = new Error('LRCLIB is rate-limiting requests. Please retry shortly.');
        error.code = 'PROVIDER_RATE_LIMIT';
        throw error;
      }
      if (response.ok) {
        const records = await response.json();
        if (Array.isArray(records)) {
          for (const record of records) {
            if (hasReadableLyrics(record)) candidates.push({ record, score: scoreRecord(record, query, song?.artistName || song?.artist) });
          }
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best || best.score < 60) return null;
    return {
      trackName: best.record.trackName || best.record.name || '',
      artistName: best.record.artistName || '',
      albumName: best.record.albumName || '',
      duration: Number(best.record.duration) || null,
      plainLyrics: String(best.record.plainLyrics || '').trim(),
      syncedLyrics: String(best.record.syncedLyrics || '').trim(),
      instrumental: Boolean(best.record.instrumental),
      source: 'LRCLIB',
      matchConfidence: best.score,
      verified: true,
    };
  }

  const api = { normalize, titleCandidates, hasReadableLyrics, scoreRecord, find };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MusicJPLyricsProvider = api;
})(typeof window !== 'undefined' ? window : globalThis);
