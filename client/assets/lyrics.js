(function (root) {
  'use strict';

  function parseLrc(input) {
    const lines = [];
    for (const raw of String(input || '').split(/\r?\n/)) {
      const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      const text = raw.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) continue;
      for (const stamp of stamps) {
        const fractionText = stamp[3] || '';
        const fraction = fractionText ? Number('0.' + fractionText) : 0;
        lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]) + fraction, text });
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  function activeLineIndex(lines, seconds) {
    let low = 0, high = lines.length - 1, found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (lines[middle].time <= seconds) { found = middle; low = middle + 1; }
      else high = middle - 1;
    }
    return found;
  }

  const swipe = document.getElementById('media-swipe');
  const vinylTab = document.getElementById('vinyl-tab');
  const lyricsTab = document.getElementById('lyrics-tab');
  const message = document.getElementById('lyrics-message');
  const syncState = document.getElementById('lyrics-sync-state');
  const body = document.getElementById('lyrics-lines');
  const audio = document.getElementById('audio-player');
  let activePanel = 0, currentKey = '', requestId = 0;
  let lyricLines = [], activeLine = -1, synchronized = false;
  let pointerStartX = 0, pointerStartY = 0, pointerTracking = false;

  function paintPanel(index) {
    activePanel = index === 1 ? 1 : 0;
    swipe.dataset.activePanel = String(activePanel);
    vinylTab.classList.toggle('active', activePanel === 0);
    lyricsTab.classList.toggle('active', activePanel === 1);
    vinylTab.setAttribute('aria-selected', String(activePanel === 0));
    lyricsTab.setAttribute('aria-selected', String(activePanel === 1));
  }

  function setPanel(index) {
    paintPanel(index);
  }

  vinylTab.addEventListener('click', () => setPanel(0));
  lyricsTab.addEventListener('click', () => setPanel(1));
  swipe.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerStartX = event.clientX;
    pointerStartY = event.clientY;
    pointerTracking = true;
  }, { passive: true });
  swipe.addEventListener('pointerup', (event) => {
    if (!pointerTracking) return;
    pointerTracking = false;
    const dx = event.clientX - pointerStartX;
    const dy = event.clientY - pointerStartY;
    if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
    setPanel(activePanel === 0 ? 1 : 0);
  }, { passive: true });
  swipe.addEventListener('pointercancel', () => { pointerTracking = false; });
  swipe.addEventListener('lostpointercapture', () => { pointerTracking = false; });

  function renderLines(data) {
    lyricLines = data.lines;
    synchronized = data.synced;
    activeLine = -1;
    body.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const line of lyricLines) {
      const item = document.createElement('p');
      item.className = 'lyrics-line';
      item.textContent = line.text;
      fragment.appendChild(item);
    }
    body.appendChild(fragment);
    syncState.textContent = synchronized ? 'Synced lyrics' : 'Plain lyrics';
    message.textContent = synchronized ? 'Lyrics follow the song as it plays.' : 'Lyrics found, but timing is unavailable for this version.';
    if (synchronized) update(audio.currentTime || 0);
  }

  function showError(text, status = 'Lyrics unavailable') {
    lyricLines = [];
    synchronized = false;
    activeLine = -1;
    body.replaceChildren();
    syncState.textContent = status;
    message.textContent = text;
  }

  function update(seconds) {
    if (!synchronized || !lyricLines.length || !Number.isFinite(seconds)) return;
    const next = activeLineIndex(lyricLines, seconds);
    if (next === activeLine) return;
    activeLine = next;
    const nodes = body.querySelectorAll('.lyrics-line');
    nodes.forEach((node, index) => {
      node.classList.toggle('active', index === next);
      node.classList.toggle('past', index < next);
    });
    if (nodes[next]) nodes[next].scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  function normalize(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\b(official|audio|video|lyrics?|lyric video|4k|hd|full song)\b/g, ' ')
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  }

  function titleCandidates(title) {
    const original = String(title || '').trim();
    const cleaned = original
      .replace(/\s*[-|]\s*(official\s*)?(music\s*)?(video|audio|lyrics?).*$/i, '')
      .replace(/\s*\((official\s*)?(music\s*)?(video|audio|lyrics?).*$/i, '')
      .replace(/\s*\[[^\]]*(official|video|audio|lyrics?)[^\]]*\]/ig, '')
      .replace(/\s*-\s*4k\b.*$/i, '').trim();
    return [...new Set([original, cleaned].filter(Boolean))];
  }

  async function fetchJson(url, signal) {
    let response;
    try {
      response = await fetch(url, { signal, headers: { Accept: 'application/json', 'X-User-Agent': 'MusicJP/1.0 (https://github.com/JAYAPRAKASHMM/music_app)' } });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Could not reach the lyrics service. Check your internet connection.');
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new Error('Lyrics service is rate-limiting requests. Please try again shortly.');
    if (response.status >= 500) throw new Error('Lyrics service is temporarily unavailable. Try again in a moment.');
    if (!response.ok) throw new Error('Lyrics service returned HTTP ' + response.status + '.');
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) throw new Error('Lyrics service returned an unexpected response.');
    return response.json();
  }

  function hasLyrics(item) {
    return !!(item && (item.syncedLyrics || item.plainLyrics));
  }

  function scoreCandidate(item, title, artist) {
    const wanted = normalize(title), found = normalize(item.trackName || item.name);
    if (!wanted || !found) return -100;
    let score = 0;
    if (found === wanted) score += 100;
    else if (found.startsWith(wanted) || wanted.startsWith(found)) score += 55;
    else if (found.includes(wanted) || wanted.includes(found)) score += 35;
    else {
      const a = new Set(wanted.split(' ')), b = new Set(found.split(' '));
      const overlap = [...a].filter(word => b.has(word)).length / Math.max(a.size, 1);
      score += overlap * 30;
    }
    const expectedArtist = normalize(artist);
    const actualArtist = normalize(item.artistName);
    if (expectedArtist && actualArtist) {
      if (expectedArtist === actualArtist) score += 25;
      else if (actualArtist.includes(expectedArtist) || expectedArtist.includes(actualArtist)) score += 10;
      else score -= 8;
    }
    return score;
  }

  async function findLyrics(song, signal) {
    const titles = titleCandidates(song.title);
    const duration = Number(song.durationSeconds) || 0;
    const artist = String(song.artistName || song.artist || '').trim();

    // Signature lookup is useful only when we have an actual artist credit.
    // YouTube channelTitle is a publisher/label frequently, so never pass it as artist.
    if (artist) {
      for (const title of titles) {
        const params = new URLSearchParams({ track_name: title, artist_name: artist });
        const exact = await fetchJson('https://lrclib.net/api/get?' + params.toString(), signal);
        if (hasLyrics(exact)) return exact;
        if (duration > 0) {
          params.set('duration', String(Math.round(duration)));
          const timed = await fetchJson('https://lrclib.net/api/get?' + params.toString(), signal);
          if (hasLyrics(timed)) return timed;
        }
      }
    }

    // Search by title independently of publisher/channel name, then rank candidates.
    for (const title of titles) {
      const params = new URLSearchParams({ track_name: title });
      const results = await fetchJson('https://lrclib.net/api/search?' + params.toString(), signal);
      if (!Array.isArray(results) || !results.length) continue;
      const ranked = results.filter(hasLyrics)
        .map(item => ({ item, score: scoreCandidate(item, title, artist) }))
        .sort((a, b) => b.score - a.score);
      if (ranked.length && ranked[0].score >= 30) return ranked[0].item;
    }

    // Last-resort broad text search catches alternate punctuation and metadata.
    const broad = await fetchJson('https://lrclib.net/api/search?' + new URLSearchParams({ q: titles.join(' ') }), signal);
    if (Array.isArray(broad)) {
      const ranked = broad.filter(hasLyrics)
        .map(item => ({ item, score: scoreCandidate(item, titles[0], artist) }))
        .sort((a, b) => b.score - a.score);
      if (ranked.length && ranked[0].score >= 30) return ranked[0].item;
    }
    throw new Error('No matching lyrics were found in the available lyrics catalogue.');
  }

  async function load(song) {
    const title = String(song?.title || '').trim();
    const key = [song?.id || song?.url || '', title, song?.artistName || song?.artist || ''].join('|').toLowerCase();
    if (!title) { currentKey = ''; ++requestId; showError('Choose a song to find its lyrics.', 'Waiting for song'); return; }
    if (key === currentKey) return;
    currentKey = key;
    const thisRequest = ++requestId;
    const controller = new AbortController();
    // Abort the previous track's request when a new song is selected.
    if (load.controller) load.controller.abort();
    load.controller = controller;
    showError('Searching by song title and checking matching versions…', 'Searching…');

    try {
      const data = await findLyrics(song, controller.signal);
      if (thisRequest !== requestId) return;
      const synced = parseLrc(data.syncedLyrics || '');
      const plain = String(data.plainLyrics || '').split(/\r?\n/)
        .map(text => ({ time: 0, text: text.trim() })).filter(line => line.text);
      if (synced.length) renderLines({ lines: synced, synced: true });
      else if (plain.length) renderLines({ lines: plain, synced: false });
      else if (data.instrumental) showError('This track is marked as instrumental.', 'Instrumental');
      else showError('A matching record exists, but it contains no readable lyrics.');
    } catch (error) {
      if (thisRequest !== requestId || error.name === 'AbortError') return;
      showError(error?.message || 'Could not load lyrics. Try again when the connection is available.');
    }
  }

  audio.addEventListener('timeupdate', () => update(audio.currentTime || 0));
  audio.addEventListener('seeked', () => update(audio.currentTime || 0));
  root.MusicJPLyrics = { parseLrc, activeLineIndex, load, update, setPanel };
})(window);
