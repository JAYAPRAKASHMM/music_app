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
    syncState.textContent = (data.source ? data.source + ' · ' : '') + (synchronized ? 'Synced lyrics' : 'Plain lyrics');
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

  async function findLyrics(song, signal) {
    // Capacitor's WebView is not served by the Express /api origin. On Android,
    // call LRCLIB directly (it explicitly enables CORS) instead of requesting
    // capacitor://localhost/api/lyrics, which has no Express route.
    if (window.Capacitor?.isNativePlatform?.()) {
      try {
        const result = await window.MusicJPLyricsProvider.find(song, undefined, signal);
        if (!result) {
          const error = new Error('No sufficiently close title match with readable lyrics was found in LRCLIB.');
          error.code = 'LYRICS_NOT_FOUND';
          throw error;
        }
        return result;
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        if (error.code) throw error;
        throw new Error('Could not reach LRCLIB directly from Android. ' + (error.message || 'Check your connection.'));
      }
    }

    const params = new URLSearchParams({
      title: String(song.title || ''),
      artist: String(song.artistName || song.artist || ''),
      durationSeconds: String(Number(song.durationSeconds) || 0),
    });
    let response;
    try {
      response = await fetch('/api/lyrics?' + params, { signal, headers: { Accept: 'application/json' } });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Could not reach MusicJP lyrics service. Check your connection.');
    }
    const payload = await response.json().catch(() => ({}));
    if (response.status === 404) {
      const error = new Error(payload.error || 'No matching lyrics were found in the available catalogues.');
      error.code = payload.code || 'LYRICS_NOT_FOUND';
      throw error;
    }
    if (response.status === 429 || response.status >= 500) {
      const error = new Error(payload.error || 'Lyrics services are temporarily unavailable. Please try again.');
      error.code = payload.code || 'LYRICS_SERVICE_UNAVAILABLE';
      throw error;
    }
    if (!response.ok) throw new Error(payload.error || 'Lyrics lookup failed.');
    return payload;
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
      else showError('The lyrics provider returned an empty record. Trying another version may help.', 'Empty lyrics response');
    } catch (error) {
      if (thisRequest !== requestId || error.name === 'AbortError') return;
      showError(error?.message || 'Could not load lyrics. Try again when the connection is available.');
    }
  }

  audio.addEventListener('timeupdate', () => update(audio.currentTime || 0));
  audio.addEventListener('seeked', () => update(audio.currentTime || 0));
  root.MusicJPLyrics = { parseLrc, activeLineIndex, load, update, setPanel };
})(window);
