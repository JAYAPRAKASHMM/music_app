(function (root) {
  'use strict';

  function parseLrc(input) {
    const lines = [];
    for (const raw of String(input || '').split(/\r?\n/)) {
      const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      const text = raw.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) continue;
      for (const stamp of stamps) {
        const fraction = stamp[3] ? Number('0.' + stamp[3]) : 0;
        lines.push({
          time: Number(stamp[1]) * 60 + Number(stamp[2]) + fraction,
          text
        });
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  function activeLineIndex(lines, seconds) {
    let low = 0;
    let high = lines.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (lines[middle].time <= seconds) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  const swipe = document.getElementById('media-swipe');
  const track = document.getElementById('media-swipe-track');
  const vinylTab = document.getElementById('vinyl-tab');
  const lyricsTab = document.getElementById('lyrics-tab');
  const message = document.getElementById('lyrics-message');
  const syncState = document.getElementById('lyrics-sync-state');
  const body = document.getElementById('lyrics-lines');
  const audio = document.getElementById('audio-player');

  let activePanel = 0;
  let currentKey = '';
  let requestId = 0;
  let lyricLines = [];
  let activeLine = -1;
  let synchronized = false;
  let startX = null;

  function setPanel(index) {
    activePanel = index === 1 ? 1 : 0;
    swipe.dataset.activePanel = String(activePanel);
    vinylTab.classList.toggle('active', activePanel === 0);
    lyricsTab.classList.toggle('active', activePanel === 1);
    vinylTab.setAttribute('aria-selected', String(activePanel === 0));
    lyricsTab.setAttribute('aria-selected', String(activePanel === 1));
  }

  vinylTab.addEventListener('click', () => setPanel(0));
  lyricsTab.addEventListener('click', () => setPanel(1));

  swipe.addEventListener('touchstart', (event) => {
    startX = event.changedTouches?.[0]?.clientX ?? null;
  }, { passive: true });
  swipe.addEventListener('touchend', (event) => {
    if (startX === null) return;
    const endX = event.changedTouches?.[0]?.clientX ?? startX;
    const delta = endX - startX;
    if (Math.abs(delta) > 45) setPanel(delta < 0 ? 1 : 0);
    startX = null;
  }, { passive: true });

  function renderLines(data) {
    lyricLines = data.lines;
    synchronized = data.synced;
    activeLine = -1;
    body.replaceChildren();
    for (const line of lyricLines) {
      const item = document.createElement('p');
      item.className = 'lyrics-line';
      item.textContent = line.text;
      body.appendChild(item);
    }
    syncState.textContent = synchronized ? 'Synced lyrics' : 'Plain lyrics';
    message.textContent = synchronized
      ? 'Lyrics follow the song as it plays.'
      : 'These lyrics are not time-synchronized.';
  }

  function showError(text) {
    lyricLines = [];
    synchronized = false;
    activeLine = -1;
    body.replaceChildren();
    syncState.textContent = 'Lyrics unavailable';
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
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  async function fetchJson(url) {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(response.status === 404 ? 'No lyrics found for this song.' : 'Lyrics service returned an error.');
    return response.json();
  }

  async function findLyrics(title, artist, duration) {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    if (duration > 0) params.set('duration', String(Math.round(duration)));
    try {
      const exact = await fetchJson('https://lrclib.net/api/get?' + params.toString());
      if (exact?.syncedLyrics || exact?.plainLyrics) return exact;
    } catch (error) {
      if (!String(error.message).includes('No lyrics found')) throw error;
    }

    const search = new URLSearchParams({ q: [title, artist].filter(Boolean).join(' ') });
    const results = await fetchJson('https://lrclib.net/api/search?' + search.toString());
    const wantedTitle = normalize(title);
    const wantedArtist = normalize(artist);
    const ranked = (Array.isArray(results) ? results : []).map((item) => {
      const foundTitle = normalize(item.trackName);
      const foundArtist = normalize(item.artistName);
      let score = 0;
      if (foundTitle === wantedTitle) score += 5;
      else if (foundTitle.includes(wantedTitle) || wantedTitle.includes(foundTitle)) score += 2;
      if (wantedArtist && foundArtist === wantedArtist) score += 2;
      else if (wantedArtist && (foundArtist.includes(wantedArtist) || wantedArtist.includes(foundArtist))) score += 1;
      return { item, score };
    }).sort((a, b) => b.score - a.score);
    const best = ranked[0]?.item;
    if (best && (best.syncedLyrics || best.plainLyrics)) return best;
    throw new Error('Lyrics are not available for this track.');
  }

  async function load(song) {
    const title = String(song?.title || '').trim();
    const artist = String(song?.channelTitle || song?.artist || '').trim();
    const key = (title + '|' + artist).toLowerCase();
    if (!title) {
      currentKey = '';
      showError('Choose a song to find its lyrics.');
      return;
    }
    if (key === currentKey) return;
    currentKey = key;
    const thisRequest = ++requestId;
    showError('Searching for lyrics…');
    syncState.textContent = 'Searching…';

    try {
      const data = await findLyrics(title, artist, Number(song?.durationSeconds) || 0);
      if (thisRequest !== requestId) return;
      const synced = parseLrc(data.syncedLyrics || '');
      const plain = String(data.plainLyrics || '').split(/\r?\n/)
        .map((text) => ({ time: 0, text: text.trim() })).filter((line) => line.text);
      if (synced.length) renderLines({ lines: synced, synced: true });
      else if (plain.length) renderLines({ lines: plain, synced: false });
      else showError('Lyrics are not available for this track.');
    } catch (error) {
      if (thisRequest !== requestId) return;
      showError(error?.message || 'Could not load lyrics. Check your internet connection and try another song.');
    }
  }

  audio.addEventListener('timeupdate', () => update(audio.currentTime || 0));
  root.MusicJPLyrics = { parseLrc, activeLineIndex, load, update, setPanel };
})(window);
