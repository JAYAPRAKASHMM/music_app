'use strict';

const { env } = require('../config/env');

const LRCLIB_BASE = 'https://lrclib.net/api';
const MUSIXMATCH_BASE = 'https://api.musixmatch.com/ws/1.1';
const cache = new Map();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 6500;

function normalize(value) {
  const text = Array.from(String(value || '').normalize('NFC'), (character) =>
    /\p{Script=Latin}/u.test(character)
      ? character.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      : character,
  ).join('');
  return text.toLocaleLowerCase()
    .replace(/\b(official|audio|video|lyrics?|lyric video|4k|hd|full song)\b/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function titleCandidates(value) {
  const original = String(value || '').trim();
  const cleaned = original
    .replace(/\\s*[-|]\\s*(official\\s*)?(music\\s*)?(video|audio|lyrics?).*$/i, '')
    .replace(/\\s*\\((official\\s*)?(music\\s*)?(video|audio|lyrics?).*$/i, '')
    .replace(/\\s*\\[[^\\]]*(official|video|audio|lyrics?)[^\\]]*\\]/ig, '')
    .replace(/\\s*-\\s*4k\\b.*$/i, '').trim();
  // YouTube metadata frequently formats titles as "Song - Artist" or
  // "Song | Artist". Search the song-title portion as a separate candidate.
  const split = cleaned.split(/\\s+(?:-|–|—|\\|)\\s+/).map(part => part.trim()).filter(Boolean);
  return [...new Set([original, cleaned, ...split].filter(Boolean))];
}

function scoreTrack(candidate, title, artist, duration) {
  const wanted = normalize(title);
  const found = normalize(candidate.trackName || candidate.name || candidate.track?.track_name);
  if (!wanted || !found) return -100;
  let score = 0;
  if (found === wanted) score += 100;
  else if (found.startsWith(wanted) || wanted.startsWith(found)) score += 58;
  else if (found.includes(wanted) || wanted.includes(found)) score += 36;
  else {
    const a = new Set(wanted.split(' ')), b = new Set(found.split(' '));
    score += [...a].filter(word => b.has(word)).length / Math.max(a.size, 1) * 30;
  }
  const actualArtist = normalize(candidate.artistName || candidate.artist?.artist_name || candidate.track?.artist_name);
  const expectedArtist = normalize(artist);
  if (expectedArtist && actualArtist) {
    if (expectedArtist === actualArtist) score += 28;
    else if (actualArtist.includes(expectedArtist) || expectedArtist.includes(actualArtist)) score += 12;
    else score -= 22; // Channel/uploader metadata is often not the recording artist.
  }
  const candidateDuration = Number(candidate.duration || candidate.track?.track_length || 0);
  if (duration > 0 && candidateDuration > 0) {
    const difference = Math.abs(candidateDuration - duration);
    if (difference <= 3) score += 18;
    else if (difference <= 8) score += 10;
    else if (difference > 20) score -= 15;
  }
  return score;
}

async function requestJson(url, { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', ...headers },
    });
    if (response.status === 404) return null;
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const error = new Error('Lyrics provider rate limit reached.');
      error.code = 'PROVIDER_RATE_LIMIT';
      error.retryAfter = retryAfter;
      throw error;
    }
    if (!response.ok) {
      const error = new Error('Lyrics provider returned HTTP ' + response.status + '.');
      error.code = 'PROVIDER_HTTP_ERROR';
      throw error;
    }
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) throw new Error('Lyrics provider returned an invalid response.');
    return response.json();
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeout = new Error('Lyrics provider request timed out.');
      timeout.code = 'PROVIDER_TIMEOUT';
      throw timeout;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function hasReadableLyrics(record) {
  if (record?.instrumental || record?.instrumental_flag) return true;
  const plain = String(record?.plainLyrics || record?.lyrics_body || '').trim();
  const synced = String(record?.syncedLyrics || record?.synced_lyrics || '')
    .replace(/\r/g, '')
    .replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
    .replace(/\[[^\]]+\]/g, '')
    .trim();
  return Boolean(plain || synced);
}

function normalizeResult(record, provider, confidence) {
  return {
    trackName: record.trackName || record.track_name || '',
    artistName: record.artistName || record.artist_name || '',
    albumName: record.albumName || record.album_name || '',
    duration: Number(record.duration || record.track_length || 0) || null,
    plainLyrics: String(record.plainLyrics || record.lyrics_body || '').trim(),
    syncedLyrics: String(record.syncedLyrics || record.synced_lyrics || '').trim(),
    instrumental: Boolean(record.instrumental || record.instrumental_flag),
    source: provider,
    matchConfidence: confidence,
    verified: true,
  };
}

async function fetchLrclib(song, titles) {
  const duration = Number(song.durationSeconds) || 0;
  const artist = String(song.artistName || song.artist || '').trim();
  const headers = {
    'User-Agent': 'MusicJP/1.0 (https://github.com/JAYAPRAKASHMM/music_app)',
    'X-User-Agent': 'MusicJP/1.0 (https://github.com/JAYAPRAKASHMM/music_app)',
  };
  const candidates = [];

  if (artist) {
    for (const title of titles) {
      const params = new URLSearchParams({ track_name: title, artist_name: artist });
      if (duration > 0) params.set('duration', String(Math.round(duration)));
      let exact = await requestJson(LRCLIB_BASE + '/get?' + params, { headers });
      // YouTube duration metadata can differ from the canonical release by more
      // than LRCLIB's strict exact-match tolerance. Retry without duration.
      if (!exact && duration > 0) {
        params.delete('duration');
        exact = await requestJson(LRCLIB_BASE + '/get?' + params, { headers });
      }
      if (exact && hasReadableLyrics(exact)) {
        const score = scoreTrack(exact, title, artist, duration);
        if (score >= 55) return normalizeResult(exact, 'LRCLIB', score);
      }
    }
  }

  for (const title of titles) {
    const params = new URLSearchParams({ track_name: title });
    const results = await requestJson(LRCLIB_BASE + '/search?' + params, { headers });
    if (!Array.isArray(results)) continue;
    for (const item of results) {
      if (hasReadableLyrics(item)) {
        candidates.push({ item, score: scoreTrack(item, title, artist, duration) });
      }
    }
  }

  // q searches every metadata field and can return noisy/empty records. Search
  // each concise title independently and never accept a record without lyrics.
  for (const title of titles.slice(0, 4)) {
    const broad = await requestJson(LRCLIB_BASE + '/search?' + new URLSearchParams({ q: title }), { headers });
    if (Array.isArray(broad)) {
      for (const item of broad) {
        if (hasReadableLyrics(item)) {
          candidates.push({ item, score: scoreTrack(item, title, artist, duration) });
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length && candidates[0].score >= 55) {
    return normalizeResult(candidates[0].item, 'LRCLIB', candidates[0].score);
  }
  return null;
}

async function fetchMusixmatch(song, titles) {
  if (!env.musixmatchApiKey) return null;
  const duration = Number(song.durationSeconds) || 0;
  const artist = String(song.artistName || song.artist || '').trim();
  const candidates = [];

  for (const title of titles) {
    const params = new URLSearchParams({
      apikey: env.musixmatchApiKey,
      q_track: title,
      f_has_lyrics: '1',
      page_size: '10',
      page: '1',
    });
    if (artist) params.set('q_artist', artist);
    const payload = await requestJson(MUSIXMATCH_BASE + '/track.search?' + params);
    const header = payload?.message?.header;
    if (!header || header.status_code !== 200) {
      if (header?.status_code === 401 || header?.status_code === 402 || header?.status_code === 403) {
        const error = new Error('Musixmatch API access is not enabled for this account or plan.');
        error.code = 'MUSIXMATCH_ACCESS_RESTRICTED';
        throw error;
      }
      continue;
    }
    for (const entry of payload.message.body?.track_list || []) {
      const track = entry.track || {};
      candidates.push({ track, score: scoreTrack(track, title, artist, duration) });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best || best.score < 75) return null;

  const params = new URLSearchParams({
    apikey: env.musixmatchApiKey,
    track_id: String(best.track.track_id),
  });
  const payload = await requestJson(MUSIXMATCH_BASE + '/track.lyrics.get?' + params);
  const header = payload?.message?.header;
  if (!header || header.status_code !== 200) {
    if (header?.status_code === 401 || header?.status_code === 402 || header?.status_code === 403) {
      const error = new Error('Musixmatch lyrics access is restricted by the current API plan.');
      error.code = 'MUSIXMATCH_ACCESS_RESTRICTED';
      throw error;
    }
    return null;
  }
  const lyrics = payload.message.body?.lyrics;
  if (!String(lyrics?.lyrics_body || '').trim()) return null;
  return normalizeResult({
    track_name: best.track.track_name,
    artist_name: best.track.artist_name,
    track_length: best.track.track_length,
    lyrics_body: lyrics.lyrics_body,
    instrumental_flag: best.track.instrumental,
  }, 'Musixmatch', best.score);
}

function cacheKey(song) {
  return [normalize(song.title), normalize(song.artistName || song.artist), Math.round(Number(song.durationSeconds) || 0)].join('|');
}

async function getLyrics(song) {
  const title = String(song.title || '').trim();
  const titles = titleCandidates(title);
  const key = cacheKey(song);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (cached) cache.delete(key);

  const providerErrors = [];
  try {
    const result = await fetchLrclib(song, titles);
    if (result) {
      cache.set(key, { value: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }
  } catch (error) {
    providerErrors.push({ provider: 'LRCLIB', error });
  }

  if (env.musixmatchApiKey) {
    try {
      const result = await fetchMusixmatch(song, titles);
      if (result) {
        cache.set(key, { value: result, expiresAt: Date.now() + CACHE_TTL_MS });
        return result;
      }
    } catch (error) {
      providerErrors.push({ provider: 'Musixmatch', error });
    }
  }

  if (providerErrors.length) {
    const rateLimited = providerErrors.find(item => item.error.code === 'PROVIDER_RATE_LIMIT');
    const accessRestricted = providerErrors.find(item => item.error.code === 'MUSIXMATCH_ACCESS_RESTRICTED');
    const error = new Error(accessRestricted
      ? 'Musixmatch is configured but this API plan does not permit lyrics retrieval.'
      : rateLimited
        ? 'Lyrics lookup is temporarily rate-limited. Please retry later.'
        : 'Lyrics providers are temporarily unavailable. Please retry later.');
    error.code = accessRestricted ? 'PROVIDER_ACCESS_RESTRICTED' : rateLimited ? 'PROVIDER_RATE_LIMIT' : 'PROVIDERS_UNAVAILABLE';
    throw error;
  }

  const error = new Error('No matching lyrics were found in the available catalogues.');
  error.code = 'LYRICS_NOT_FOUND';
  throw error;
}

function getProviderStatus() {
  return {
    primary: 'LRCLIB',
    secondary: 'Musixmatch',
    musixmatchConfigured: Boolean(env.musixmatchApiKey),
    transcription: {
      available: false,
      reason: 'Transcription is intentionally disabled until MusicJP has an authorized audio source and an enabled transcription service.',
    },
  };
}

module.exports = { getLyrics, getProviderStatus, normalize, scoreTrack, hasReadableLyrics, titleCandidates };
