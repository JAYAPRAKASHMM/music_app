lucide.createIcons();

const AppConfig = (() => {
  const getSaved = () => {
    try { return JSON.parse(localStorage.getItem('monify_user_config')) || {}; }
    catch { return {}; }
  };
  const save = (obj) => localStorage.setItem('monify_user_config', JSON.stringify(obj));
  
  return {
    get defaultSong() { return getSaved().defaultSong || window.MONIFY_CONFIG.defaultSong; },
    set defaultSong(val) { const s = getSaved(); s.defaultSong = val; save(s); },
    get trendingQuery() { return getSaved().trendingQuery || window.MONIFY_CONFIG.trendingQuery || 'tamil trending songs'; },
    set trendingQuery(val) { const s = getSaved(); s.trendingQuery = val; save(s); },
    get trendingLimit() { return parseInt(getSaved().trendingLimit || window.MONIFY_CONFIG.trendingLimit || 50, 10); },
    set trendingLimit(val) { const s = getSaved(); s.trendingLimit = val; save(s); },
    get minDuration() { return parseInt(getSaved().minDuration || window.MONIFY_CONFIG.minDurationSeconds || 120, 10); },
    set minDuration(val) { const s = getSaved(); s.minDuration = val; save(s); },
    get voiceListenerEnabled() {
      const saved = getSaved();
      return saved.voiceListenerEnabled === true;
    },
    set voiceListenerEnabled(val) {
      const s = getSaved();
      s.voiceListenerEnabled = Boolean(val);
      save(s);
    },
    reset(key) { 
       const s = getSaved(); 
       if (key) { delete s[key]; } else { Object.keys(s).forEach(k => delete s[k]); }
       save(s); 
    }
  };
})();

const FALLBACK_THUMBNAIL = '/assets/logo.svg';

const elements = {
  playerView: document.getElementById('player-view'),
  searchView: document.getElementById('search-view'),
  searchTrigger: document.getElementById('search-trigger'),
  qualityMenuBtn: document.getElementById('quality-menu-btn'),
  qualityMenu: document.getElementById('quality-menu'),
  openResBtn: document.getElementById('open-resolutions-btn'),
  backToMainBtn: document.getElementById('back-to-main-btn'),
  mainOpts: document.getElementById('main-quality-options'),
  resSub: document.getElementById('resolutions-submenu'),
  vinylDisc: document.getElementById('vinyl-disc'),
  discThumbnail: document.getElementById('disc-thumbnail'),
  selectedTitle: document.getElementById('selected-title'),
  selectedArtist: document.getElementById('selected-artist'),
  downloadBtn: document.getElementById('download-btn'),
  playBtn: document.getElementById('play-btn'),
  playGlyph: document.getElementById('play-glyph'),
  loadingIndicator: document.getElementById('loading-indicator'),
  playerStatus: document.getElementById('player-status'),
  audio: document.getElementById('audio-player'),
  urlInput: document.getElementById('url-input'),
  backBtn: document.getElementById('back-btn'),
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('search-input'),
  results: document.getElementById('results'),
  searchCount: document.getElementById('search-count'),
  resultsLabel: document.getElementById('results-label'),
  progressSlider: document.getElementById('progress-slider'),
  currentTime: document.getElementById('current-time'),
  totalTime: document.getElementById('total-time'),
  prevBtn: document.getElementById('prev-btn'),
  nextBtn: document.getElementById('next-btn'),
  recentBtn: document.getElementById('recent-btn'),
};

const state = {
  isPlaying: false,
  isLoading: false,
  selectedVideo: null,
  searchResults: [],
  trendingResults: [],
  recentlyPlayed: JSON.parse(localStorage.getItem('monify_recent') || '[]'),
  cache: new Map(),
  activeQueryLabel: 'Results',
  progressLocked: false,
  metadataCache: new Map(),
  queue: [],
};

function hasNativeBackend() {
  return !!window.Capacitor?.Plugins?.LocalBackendPlugin;
}

function getApiBaseUrl() {
  return `${window.location.protocol}//${window.location.host}`;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }

  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function getKnownDuration() {
  if (Number.isFinite(elements.audio.duration) && elements.audio.duration > 0) {
    return elements.audio.duration;
  }

  return state.selectedVideo?.durationSeconds || 0;
}

function updateProgressUi(current = elements.audio.currentTime || 0) {
  const duration = getKnownDuration();
  const progress = duration > 0 ? Math.min((current / duration) * 100, 100) : 0;
  elements.progressSlider.value = progress;
  elements.progressSlider.style.setProperty('--progress', `${progress}%`);
  elements.currentTime.textContent = formatTime(current);
  elements.totalTime.textContent = formatTime(duration);
}

function setPlayerStatus(message) {
  elements.playerStatus.textContent = message;
}

function refreshIcons() {
  lucide.createIcons();
}

function setLoading(isLoading) {
  state.isLoading = isLoading;
  elements.loadingIndicator.classList.toggle('hidden', !isLoading);
  elements.playGlyph.classList.toggle('hidden', isLoading);
}

function setPlaying(isPlaying) {
  state.isPlaying = isPlaying;
  elements.vinylDisc.classList.toggle('playing', isPlaying);
  elements.playGlyph.innerHTML = `<i data-lucide="${isPlaying ? 'pause' : 'play'}"></i>`;
  refreshIcons();
}

function buildSongMeta(video) {
  const parts = [];
  if (video.channelTitle) {
    parts.push(video.channelTitle);
  }
  if (video.note) {
    parts.push(video.note);
  }
  return parts.join(' • ');
}

function getCompactTitle(title) {
  const normalized = String(title || '').trim();
  if (!normalized) {
    return 'Loading title...';
  }

  const words = normalized.split(/\s+/);
  if (words.length <= 5) {
    return words.join(' ');
  }

  return `${words.slice(0, 5).join(' ')}...`;
}

function applySongToUi(video) {
  elements.selectedTitle.textContent = getCompactTitle(video.title);
  elements.selectedTitle.title = video.title || '';
  elements.selectedArtist.textContent = buildSongMeta(video);
  elements.urlInput.value = video.url;
  elements.discThumbnail.src = video.thumbnail || FALLBACK_THUMBNAIL;
  elements.discThumbnail.alt = `${video.title || 'Song'} thumbnail`;
  elements.discThumbnail.classList.toggle('local-thumb', !!video.isLocalThumb);
  elements.qualityMenuBtn.style.display = '';
  if (elements.openResBtn) elements.openResBtn.style.display = video.isLocalThumb ? 'none' : '';
  elements.totalTime.textContent = formatTime(video.durationSeconds || 0);
  updateProgressUi(0);
}

async function resolveSongMetadata(video) {
  if (!video?.url) {
    return video;
  }

  if (video.title && video.channelTitle && video.thumbnail) {
    return video;
  }

  if (state.metadataCache.has(video.url)) {
    return {
      ...video,
      ...state.metadataCache.get(video.url),
    };
  }

  // If native, skip /api/resolve because performNativeYoutubeSearch already gets high-res thumbs
  if (hasNativeBackend()) {
    return video;
  }

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/resolve?url=${encodeURIComponent(video.url)}`);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Resolve failed.');
    }

    const cleanTitle = (data.title || video.title || 'Unknown title').replace(/\bvideo\b/gi, '').replace(/\s{2,}/g, ' ').trim();

    const resolved = {
      title: cleanTitle,
      channelTitle: data.channelTitle || video.channelTitle || '',
      thumbnail: data.thumbnail || video.thumbnail || FALLBACK_THUMBNAIL,
    };

    state.metadataCache.set(video.url, resolved);

    return {
      ...video,
      ...resolved,
    };
  } catch (error) {
    console.error('Metadata resolve failed:', error);
    return {
      ...video,
      title: video.title || 'Unknown title',
      channelTitle: video.channelTitle || '',
      thumbnail: video.thumbnail || FALLBACK_THUMBNAIL,
    };
  }
}

async function selectVideo(video, options = {}) {
  state.selectedVideo = { ...video };
  applySongToUi(state.selectedVideo);

  // Add to recently played (avoiding immediate duplicates)
  if (!state.recentlyPlayed.length || state.recentlyPlayed[0].url !== video.url) {
    state.recentlyPlayed = [state.selectedVideo, ...state.recentlyPlayed.filter(v => v.url !== video.url)].slice(0, 20);
    localStorage.setItem('monify_recent', JSON.stringify(state.recentlyPlayed));
  }

  if (!options.keepSearchOpen) {
    hideSearchView();
  }

  const resolvedVideo = await resolveSongMetadata(state.selectedVideo);
  if (state.selectedVideo?.url !== video.url) {
    return;
  }

  state.selectedVideo = resolvedVideo;
  applySongToUi(state.selectedVideo);
  window.MusicJPLyrics?.load(state.selectedVideo);

  if (!options.keepStatus) {
    setPlayerStatus('Ready to play');
  }
}

function renderResults(items) {
  elements.results.innerHTML = '';
  state.queue = items;
  elements.searchCount.textContent = `${items.length} songs`;
  elements.resultsLabel.textContent = state.activeQueryLabel;

  if (!items.length) {
    elements.results.innerHTML = '<p class="empty-state">No songs found.</p>';
    return;
  }

  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-item';
    btn.innerHTML = `
      <img src="${item.thumbnail || FALLBACK_THUMBNAIL}" class="result-thumb" alt="${item.title}">
      <div class="result-info">
        <h3>${item.title}</h3>
        <p>${item.channelTitle || 'Unknown'}</p>
      </div>
      <span class="result-play-btn"><i data-lucide="play"></i></span>
    `;
    btn.addEventListener('click', async () => {
      state.queue = items;
      await selectVideo(item);
      startPlayback();
    });
    elements.results.appendChild(btn);
  });

  const voiceListenerStatus = document.getElementById('voice-listener-status');
  const voiceListenerLabel = document.getElementById('voice-listener-label');

  function setListenerStatus(active) {
    nativeVoiceActive = active;
    voiceListenerStatus?.classList.toggle('active', active);
    if (voiceListenerLabel) voiceListenerLabel.textContent = active ? 'Listener on' : 'Listener off';
    voiceControlBtn?.classList.toggle('listening', active);
  }

  voiceListenerStatus?.addEventListener('click', () => {
    if (nativeVoiceActive) {
      window.Capacitor?.Plugins?.VoiceControlPlugin?.stopWakeWord?.();
      setListenerStatus(false);
    } else {
      showVoiceProgress('Listening', 'Say “MusicJP” and a command.');
      startVoiceRecognition();
    }
  });

  refreshIcons();
}

function parseIsoDuration(duration) {
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = parseInt(match[1] || 0, 10);
  const m = parseInt(match[2] || 0, 10);
  const s = parseInt(match[3] || 0, 10);
  return h * 3600 + m * 60 + s;
}

async function performNativeYoutubeSearch(query) {
  const apiKey = window.MONIFY_CONFIG?.youtubeApiKey || localStorage.getItem('youtubeApiKey');
  if (!apiKey) {
    throw new Error('YouTube API key is missing. Set it in config or localStorage.');
  }

  const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

  // Step 1: Search for Video IDs
  const searchParams = new URLSearchParams({
    key: apiKey,
    q: query,
    part: 'snippet',
    type: 'video',
    maxResults: '20',
    videoEmbeddable: 'true',
    safeSearch: 'moderate',
  });
  const searchRes = await fetch(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
  const searchData = await searchRes.json();
  if (!searchRes.ok) throw new Error(searchData.error?.message || 'YT Search failed');

  const videoIds = (searchData.items || []).map(i => i.id?.videoId).filter(Boolean);
  if (!videoIds.length) return [];

  // Step 2: Fetch Details (Duration)
  const detailsParams = new URLSearchParams({
    key: apiKey,
    id: videoIds.join(','),
    part: 'contentDetails,snippet',
    maxResults: String(videoIds.length),
  });
  const detailsRes = await fetch(`${YOUTUBE_API_BASE}/videos?${detailsParams.toString()}`);
  const detailsData = await detailsRes.json();
  if (!detailsRes.ok) throw new Error(detailsData.error?.message || 'YT Details failed');

  return (detailsData.items || []).map((item) => {
    const durationSeconds = parseIsoDuration(item.contentDetails?.duration || '');
    const thumbnail = item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || '';
    return {
      id: item.id,
      title: item.snippet?.title || '',
      channelTitle: item.snippet?.channelTitle || '',
      thumbnail: thumbnail,
      url: `https://www.youtube.com/watch?v=${item.id}`,
      durationSeconds: durationSeconds,
    };
  })
    .filter(item => item.durationSeconds >= AppConfig.minDuration)
    .filter(item => !item.title.toLowerCase().includes('#shorts'));
}

async function searchVideos(query, options = {}) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return [];
  }

  if (state.cache.has(normalizedQuery)) {
    const cached = state.cache.get(normalizedQuery);
    if (!options.skipRender) {
      state.searchResults = cached;
      state.activeQueryLabel = options.label || 'Results';
      renderResults(cached);
    }
    return cached;
  }

  if (!options.skipRender) {
    elements.results.innerHTML = '<p class="empty-state">Loading songs...</p>';
    elements.searchCount.textContent = '';
  }

  let rawResults = [];

  if (window.Capacitor?.isNativePlatform?.()) {
    rawResults = await performNativeYoutubeSearch(query);
  } else {
    const response = await fetch(`${getApiBaseUrl()}/api/search?q=${encodeURIComponent(query)}&minDuration=${AppConfig.minDuration}`);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Search failed.');
    }
    rawResults = data.results || [];
  }

  const limit = options.limit || rawResults.length || 0;
  const results = rawResults.slice(0, limit).map((item) => {
    const cleanTitle = (item.title || '').replace(/\bvideo\b/gi, '').replace(/\s{2,}/g, ' ').trim();
    return { ...item, title: cleanTitle };
  });

  state.cache.set(normalizedQuery, results);

  if (options.cacheAsTrending) {
    state.trendingResults = results.slice(0, 10);
  }

  if (!options.skipRender) {
    state.searchResults = results;
    state.activeQueryLabel = options.label || 'Results';
    renderResults(results);
  }

  return results;
}

async function preloadTrending() {
  try {
    const cached = localStorage.getItem('monify_trending');
    const cacheTime = localStorage.getItem('monify_trending_time');

    // Use cache if less than 2 hours old
    if (cached && cacheTime && (Date.now() - parseInt(cacheTime, 10) < 2 * 60 * 60 * 1000)) {
      state.trendingResults = JSON.parse(cached);
      return;
    }

    const results = await searchVideos(AppConfig.trendingQuery, {
      skipRender: true,
      cacheAsTrending: false, // We'll handle caching manually here
      limit: AppConfig.trendingLimit,
    });

    state.trendingResults = results;
    localStorage.setItem('monify_trending', JSON.stringify(results));
    localStorage.setItem('monify_trending_time', Date.now().toString());
  } catch (error) {
    console.error('Trending preload failed:', error);
  }
}

function showSearchView() {
  elements.playerView.classList.add('hidden');
  elements.searchView.classList.remove('hidden');
  elements.searchInput.focus();

  const cachedTrending = state.cache.get(AppConfig.trendingQuery) || state.trendingResults;
  if (cachedTrending.length) {
    state.searchResults = cachedTrending;
    state.activeQueryLabel = 'Trending Now';
    renderResults(cachedTrending);
    return;
  }

  searchVideos(AppConfig.trendingQuery, {
    cacheAsTrending: true,
    limit: AppConfig.trendingLimit,
    label: 'Trending Now',
  }).catch((error) => {
    console.error('Search preload failed:', error);
    elements.results.innerHTML = '<p class="error-state">Unable to load songs.</p>';
  });
}

function hideSearchView() {
  elements.searchView.classList.add('hidden');
  const dView = document.getElementById('downloads-view');
  if (dView && !dView.classList.contains('hidden')) {
     return; // Don't show player if downloads is active
  }
  elements.playerView.classList.remove('hidden');
}

function buildMediaUrl(endpoint, extraParams = {}) {
  const activeQ = document.querySelector('.qc-btn.active');
  const params = new URLSearchParams({
    url: elements.urlInput.value,
    quality: activeQ ? activeQ.dataset.val : '128k',
    ...extraParams,
  });

  return `${getApiBaseUrl()}${endpoint}?${params.toString()}`;
}

function normalizeYoutubeUrl(videoUrl) {
  try {
    const parsed = new URL(videoUrl);
    const host = parsed.hostname.replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) {
        return `https://www.youtube.com/watch?v=${id}`;
      }
    }

    const id = parsed.searchParams.get('v');
    if (id) {
      return `https://www.youtube.com/watch?v=${id}`;
    }
  } catch (error) {
    console.warn('Could not normalize YouTube URL:', error);
  }

  return videoUrl;
}

function shouldRetryNativeResolve(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return message.includes('no audio streams found') || message.includes('page needs to be reloaded');
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestNativeStreamUrl(videoUrl) {
  const result = await window.Capacitor.Plugins.LocalBackendPlugin.getStreamUrl({
    url: normalizeYoutubeUrl(videoUrl)
  });

  const trimmedUrl = typeof result.url === 'string' ? result.url.trim() : null;
  if (!trimmedUrl) {
    throw new Error('LocalBackendPlugin returned an empty or invalid stream URL string');
  }

  return trimmedUrl;
}

async function resolveStreamUrl(videoUrl) {
  if (hasNativeBackend()) {
    try {
      return await requestNativeStreamUrl(videoUrl);
    } catch (error) {
      if (shouldRetryNativeResolve(error)) {
        console.warn('Retrying transient native stream resolution failure:', error);
        await wait(250);
        return requestNativeStreamUrl(videoUrl);
      }

      console.error('LocalBackendPlugin getStreamUrl failed:', error);
      throw error;
    }
  }

  return buildMediaUrl('/api/stream');
}

async function startPlayback() {
  if (!state.selectedVideo) {
    return;
  }


  setLoading(true);
  setPlayerStatus('Starting stream...');

  try {
    let nextSrc;
    if (state.selectedVideo.isLocalThumb) {
      if (state.selectedVideo.url.startsWith('mock/')) throw new Error('Mock file - wont play in browser');
      nextSrc = state.selectedVideo.url;
    } else {
      nextSrc = await resolveStreamUrl(state.selectedVideo.url);
    }

    if (!nextSrc) {
      throw new Error('Received empty stream URL');
    }

    if (elements.audio.src !== nextSrc) {
      elements.audio.src = nextSrc;
    }

    await elements.audio.play();
    setPlaying(true);
    setPlayerStatus(`Playing ${state.selectedVideo.title}`);
  } catch (error) {
    console.error('Playback failed:', error);
    stopPlayback(true);
    setPlayerStatus('Playback failed. Try another song.');
  } finally {
    setLoading(false);
  }
}

function stopPlayback(silent = false) {
  elements.audio.pause();

  // CRITICAL FIX: Murder the HTTP connection to prevent server leak
  if (elements.audio.src) {
    elements.audio.removeAttribute('src');
    elements.audio.load();
  }

  setPlaying(false);
  setLoading(false);
  updateProgressUi(0);
  if (!silent) {
    setPlayerStatus('Ready to play');
  }
}

function togglePlayback() {
  if (!state.selectedVideo) {
    return;
  }

  if (!elements.audio.src) {
    startPlayback();
    return;
  }

  if (!elements.audio.paused) {
    elements.audio.pause();
    setPlaying(false);
    setPlayerStatus('Paused');
    return;
  }

  elements.audio.play()
    .then(() => {
      setPlaying(true);
      setPlayerStatus(`Playing ${state.selectedVideo.title}`);
    })
    .catch((error) => {
      console.error('Resume failed:', error);
      setPlayerStatus('Playback failed. Try another song.');
    });
}

function getPlaybackPool() {
  if (state.queue.length) return state.queue;
  if (state.selectedVideo?.isLocalThumb) {
    if (localDownloadsState.allSongs.length > 0) {
      return localDownloadsState.allSongs.map(song => {
         let src = song.path;
         if (window.Capacitor?.convertFileSrc) {
           src = window.Capacitor.convertFileSrc(src.startsWith('/') ? 'file://' + src : src);
         }
         return {
           id: song.path, title: song.title.replace(/\.[^/.]+$/, ''),
           channelTitle: 'Local Audio', thumbnail: song.thumbnail || FALLBACK_THUMBNAIL, url: src, durationSeconds: 0,
           isLocalThumb: true
         };
      });
    }
    return [state.selectedVideo];
  }
  return state.trendingResults.length ? state.trendingResults : [AppConfig.defaultSong];
}

function chooseAdjacent(direction) {
  const pool = getPlaybackPool();
  if (!pool.length) {
    return null;
  }

  const currentIndex = pool.findIndex((item) => item.id === state.selectedVideo?.id || item.url === state.selectedVideo?.url);
  if (currentIndex === -1) {
    return pool[0];
  }

  const nextIndex = (currentIndex + direction + pool.length) % pool.length;
  return pool[nextIndex];
}

function chooseRandomTrending() {
  const pool = getPlaybackPool();
  if (!pool.length) {
    return null;
  }

  const candidates = pool.filter((item) => item.id !== state.selectedVideo?.id);
  if (!candidates.length) {
    return pool[0];
  }

  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function playChosen(video) {
  if (!video) {
    return;
  }

  await selectVideo(video);
  startPlayback();
}

async function downloadSelectedVideo() {
  if (!state.selectedVideo) {
    return;
  }

  const durationSeconds = state.selectedVideo.durationSeconds || 0;
  if (durationSeconds > 420) {
    const min = Math.round(durationSeconds / 60);
    showTopToast(`🎙️ Bro, ${min} minutes?! That's not a song, that's a podcast! Play something a little shorter.`, 6000);
    return;
  }

  const fileTitle = state.selectedVideo.title || 'song';

  if (hasNativeBackend()) {
    setLoading(true);
    setPlayerStatus('Preparing download...');

    try {
      let result;
      try {
        result = await window.Capacitor.Plugins.LocalBackendPlugin.download({
          url: normalizeYoutubeUrl(state.selectedVideo.url),
          title: fileTitle,
        });
      } catch (firstError) {
        if (shouldRetryNativeResolve(firstError)) {
          console.warn('Download attempt failed, retrying...', firstError);
          setPlayerStatus('Retrying download...');
          await wait(500);
          result = await window.Capacitor.Plugins.LocalBackendPlugin.download({
            url: normalizeYoutubeUrl(state.selectedVideo.url),
            title: fileTitle,
          });
        } else {
          throw firstError;
        }
      }
      const downloadLabel = result?.filename ? `: ${result.filename}` : '';
      setPlayerStatus(`Download started${downloadLabel}`);
    } catch (error) {
      console.error('Native download failed:', error);
      setPlayerStatus('Download failed. Try again.');
    } finally {
      setLoading(false);
    }

    return;
  }

  const anchor = document.createElement('a');
  anchor.href = buildMediaUrl('/api/download', { title: fileTitle, duration: durationSeconds });
  anchor.download = `${fileTitle}.mp3`;
  anchor.click();
  setPlayerStatus('Download started');
}

elements.searchTrigger.addEventListener('click', showSearchView);
elements.backBtn.addEventListener('click', hideSearchView);
elements.qualityMenuBtn.addEventListener('click', () => {
  elements.qualityMenu.classList.toggle('hidden');
  if (!elements.qualityMenu.classList.contains('hidden') && elements.mainOpts && elements.resSub) {
    elements.mainOpts.classList.remove('hidden');
    elements.resSub.classList.add('hidden');
  }
});

elements.openResBtn?.addEventListener('click', () => {
  elements.mainOpts.classList.add('hidden');
  elements.resSub.classList.remove('hidden');
});

elements.backToMainBtn?.addEventListener('click', () => {
  elements.resSub.classList.add('hidden');
  elements.mainOpts.classList.remove('hidden');
});

document.addEventListener('click', (event) => {
  if (!elements.qualityMenu.contains(event.target) && !elements.qualityMenuBtn.contains(event.target)) {
    elements.qualityMenu.classList.add('hidden');
  }
});

// Custom quality button delegation
document.getElementById('custom-quality-select')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.qc-btn');
  if (!btn) return;
  document.querySelectorAll('.qc-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  elements.qualityMenu.classList.add('hidden');
  if (state.isPlaying && !state.selectedVideo?.isLocalThumb) startPlayback();
  showTopToast(`Quality set to ${btn.dataset.val}`);
});

// Config button
document.getElementById('open-config-btn')?.addEventListener('click', () => {
  elements.qualityMenu.classList.add('hidden');
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  document.getElementById('config-min-duration').value = AppConfig.minDuration;
  document.getElementById('config-trending-query').value = AppConfig.trendingQuery;
  document.getElementById('config-trending-limit').value = AppConfig.trendingLimit;
  document.getElementById('config-default-url').value = AppConfig.defaultSong?.url || '';
  document.getElementById('config-api-key').value = AppConfig.youtubeApiKey ? '••••••••••••' : '';
  const listenerToggle = document.getElementById('config-voice-listener');
  if (listenerToggle) listenerToggle.checked = AppConfig.voiceListenerEnabled;
  modal.classList.remove('hidden');
  lucide.createIcons();
});

document.getElementById('close-settings-btn')?.addEventListener('click', () => {
  document.getElementById('settings-modal')?.classList.add('hidden');
});

document.getElementById('settings-modal')?.addEventListener('click', (e) => {
  if (e.target === document.getElementById('settings-modal'))
    document.getElementById('settings-modal').classList.add('hidden');
});

document.getElementById('reset-min-duration')?.addEventListener('click', () => {
  AppConfig.reset('minDuration'); showTopToast('Min duration reset to default');
});
document.getElementById('reset-trending-query')?.addEventListener('click', () => {
  AppConfig.reset('trendingQuery'); showTopToast('Trending query reset to default');
});
document.getElementById('reset-trending-limit')?.addEventListener('click', () => {
  AppConfig.reset('trendingLimit'); showTopToast('Trending limit reset to default');
});
document.getElementById('reset-default-song')?.addEventListener('click', () => {
  AppConfig.reset('defaultSong'); showTopToast('Default song reset to default');
  document.getElementById('config-default-url').value = AppConfig.defaultSong?.url || '';
});

document.getElementById('reset-api-key')?.addEventListener('click', () => {
  AppConfig.reset('youtubeApiKey'); showTopToast('API key reset to default');
  document.getElementById('config-api-key').value = '';
});

// Enter key triggers Apply in the settings modal
document.getElementById('settings-modal')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('save-settings-btn')?.click();
});

document.getElementById('save-settings-btn')?.addEventListener('click', async () => {
  const minD = parseInt(document.getElementById('config-min-duration').value, 10);
  const tQ = document.getElementById('config-trending-query').value.trim();
  const tL = parseInt(document.getElementById('config-trending-limit').value, 10);
  const rawUrl = document.getElementById('config-default-url').value.trim();
  const apiKey = document.getElementById('config-api-key').value.trim();
  const listenerEnabled = document.getElementById('config-voice-listener')?.checked ?? true;
  AppConfig.voiceListenerEnabled = listenerEnabled;
  if (listenerEnabled) {
    window.Capacitor?.Plugins?.VoiceControlPlugin?.startWakeWord?.().catch(() => {});
  } else {
    window.Capacitor?.Plugins?.VoiceControlPlugin?.stopSession?.();
  }

  if (minD > 0) AppConfig.minDuration = minD;
  if (tQ) AppConfig.trendingQuery = tQ;
  if (tL > 0) AppConfig.trendingLimit = tL;
  if (apiKey) AppConfig.youtubeApiKey = apiKey;

  if (rawUrl && rawUrl.includes('youtube.com')) {
    try {
      showTopToast('Resolving song metadata…');
      const res = await fetch(`${getApiBaseUrl()}/api/resolve?url=${encodeURIComponent(rawUrl)}`);
      const data = await res.json();
      if (res.ok && data.title) {
        AppConfig.defaultSong = {
          id: data.id || '', title: data.title, channelTitle: data.channelTitle || '',
          url: rawUrl, thumbnail: data.thumbnail || `https://img.youtube.com/vi/${data.id}/hqdefault.jpg`,
          durationSeconds: data.durationSeconds || 0, note: 'user addicted to this shit🎵'
        };
      }
    } catch(e) { console.error('resolve failed', e); }
  }

  document.getElementById('settings-modal')?.classList.add('hidden');
  showTopToast('Settings saved! Restart app to apply all changes.');
});

// Clear Caches
document.getElementById('clear-cache-btn')?.addEventListener('click', () => {
  localStorage.removeItem('monify_trending');
  localStorage.removeItem('monify_trending_time');
  localStorage.removeItem('monify_recent');
  state.trendingResults = [];
  state.recentlyPlayed = [];
  state.cache.clear();
  elements.qualityMenu.classList.add('hidden');
  showTopToast('All caches cleared! ✓');
});

function showToast(msg, duration = 2800) { showBottomToast(msg, duration); }

function showBottomToast(msg, duration = 2800) {
  const tc = document.getElementById('toast-container');
  if (!tc) return;
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'background:rgba(15,25,15,0.95);color:#fff;padding:12px 20px;border-radius:10px;font-size:0.9rem;border:1px solid rgba(38,192,90,0.4);box-shadow:0 4px 20px rgba(0,0,0,0.5);backdrop-filter:blur(10px);transition:opacity 0.4s ease;white-space:nowrap;';
  tc.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 400); }, duration);
}

function showTopToast(msg, duration = 3500) {
  const tc = document.getElementById('toast-top-container');
  if (!tc) return;
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'background:rgba(15,25,15,0.97);color:#fff;padding:14px 22px;border-radius:12px;font-size:0.95rem;border:1px solid rgba(255,120,80,0.5);box-shadow:0 6px 28px rgba(0,0,0,0.6);backdrop-filter:blur(12px);transition:opacity 0.4s ease;max-width:90vw;text-align:center;line-height:1.4;';
  tc.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 400); }, duration);
}

elements.playBtn.addEventListener('click', togglePlayback);
elements.downloadBtn.addEventListener('click', downloadSelectedVideo);
elements.recentBtn?.addEventListener('click', () => {
  elements.playerView.classList.add('hidden');
  elements.searchView.classList.remove('hidden');
  state.activeQueryLabel = 'Recently Played';
  renderResults(state.recentlyPlayed);
});
elements.prevBtn.addEventListener('click', () => { 
  playChosen(chooseAdjacent(-1));
});
elements.nextBtn.addEventListener('click', () => { playChosen(chooseAdjacent(1)); });

elements.searchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = elements.searchInput.value.trim();
  if (!query) {
    return;
  }

  try {
    await searchVideos(query, { label: 'Search results' });
  } catch (error) {
    console.error('Search failed:', error);
    elements.results.innerHTML = '<p class="error-state">Error performing search.</p>';
  }
});

elements.progressSlider.addEventListener('input', () => {
  state.progressLocked = true;
  const duration = getKnownDuration();
  const targetTime = (Number(elements.progressSlider.value) / 100) * duration;
  elements.progressSlider.style.setProperty('--progress', `${elements.progressSlider.value}%`);
  elements.currentTime.textContent = formatTime(targetTime);
});

elements.progressSlider.addEventListener('change', () => {
  const duration = getKnownDuration();
  if (duration > 0) {
    elements.audio.currentTime = (Number(elements.progressSlider.value) / 100) * duration;
  }
  state.progressLocked = false;
});

elements.audio.addEventListener('loadedmetadata', () => {
  updateProgressUi(elements.audio.currentTime || 0);
});

elements.audio.addEventListener('timeupdate', () => {
  if (!state.progressLocked) {
    updateProgressUi(elements.audio.currentTime || 0);
  }
});

elements.audio.addEventListener('playing', () => {
  setPlaying(true);
  setLoading(false);
});

elements.audio.addEventListener('pause', () => {
  if (!elements.audio.ended && !state.isLoading) {
    setPlaying(false);
  }
});

elements.audio.addEventListener('error', (e) => {
  const mediaError = elements.audio.error;
  console.error(`[AUDIO ERROR EVENT] Code: ${mediaError ? mediaError.code : 'Unknown'}, Message: ${mediaError ? mediaError.message : 'Unknown'}`, e);
  stopPlayback(true);
  setPlayerStatus('Stream error. Try another song.');
});


elements.audio.addEventListener('ended', () => {
  setPlaying(false);
  playChosen(chooseAdjacent(1));
});

const downloadsView = document.getElementById('downloads-view');
const downloadsTrigger = document.getElementById('downloads-trigger');
const downloadsBackBtn = document.getElementById('downloads-back-btn');
const downloadsResults = document.getElementById('downloads-results');
const downloadsCount = document.getElementById('downloads-count');
const downloadsSearchInput = document.getElementById('downloads-search-input');
const downloadsPrevPage = document.getElementById('downloads-prev-page');
const downloadsNextPage = document.getElementById('downloads-next-page');
const downloadsPageInfo = document.getElementById('downloads-page-info');
const downloadsPagination = document.getElementById('downloads-pagination');

class TrieNode {
  constructor() {
    this.children = {};
    this.songs = [];
  }
}

const localDownloadsState = {
  allSongs: [],
  trieRoot: new TrieNode(),
  currentPage: 1,
  currentQuery: ''
};

function insertTrie(title, song) {
  const words = title.toLowerCase().split(/[^a-z0-9]+/);
  for (const word of words) {
    if (!word) continue;
    let curr = localDownloadsState.trieRoot;
    for (let i = 0; i < word.length; i++) {
      const char = word[i];
      if (!curr.children[char]) curr.children[char] = new TrieNode();
      curr = curr.children[char];
      if (!curr.songs.includes(song)) curr.songs.push(song);
    }
  }
}

function searchTrie(query) {
  if (!query) return localDownloadsState.allSongs;
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return localDownloadsState.allSongs;

  let resultSets = [];
  for (const word of words) {
    let node = localDownloadsState.trieRoot;
    let found = true;
    for (let i = 0; i < word.length; i++) {
      const char = word[i];
      if (node.children[char]) node = node.children[char];
      else { found = false; break; }
    }
    if (found) resultSets.push(new Set(node.songs));
    else return []; 
  }
  
  if (!resultSets.length) return [];
  let intersection = new Set(resultSets[0]);
  for (let i = 1; i < resultSets.length; i++) {
      intersection = new Set([...intersection].filter(x => resultSets[i].has(x)));
  }
  return Array.from(intersection);
}

async function renderDownloadsPage(page = 1, query = '') {
  localDownloadsState.currentPage = page;
  localDownloadsState.currentQuery = query;
  
  if (!localDownloadsState.allSongs.length && !query) {
    downloadsResults.innerHTML = '<p class="empty-state">Scanning downloads...</p>';
    if (window.Capacitor?.Plugins?.LocalBackendPlugin?.getSavedSongs) {
      try {
        const res = await window.Capacitor.Plugins.LocalBackendPlugin.getSavedSongs();
        localDownloadsState.allSongs = res.songs || [];
      } catch(e) { console.error('Failed to get saved songs', e); }
    } else {
      localDownloadsState.allSongs = Array.from({length: 120}, (_, i) => ({
        title: `Mock Local Song ${i+1}`,
        path: `mock/song_${i+1}.mp3`,
        lastModified: Date.now() - i*1000
      }));
    }
    localDownloadsState.trieRoot = new TrieNode();
    for (const song of localDownloadsState.allSongs) {
      insertTrie(song.title, song);
    }
  }
  
  const filtered = searchTrie(query);
  const totalPages = Math.ceil(filtered.length / 100) || 1;
  const start = (page - 1) * 100;
  const pageSongs = filtered.slice(start, start + 100);
  
  downloadsCount.textContent = `${filtered.length} songs`;
  downloadsPageInfo.textContent = `Page ${page} of ${totalPages}`;
  downloadsPrevPage.disabled = page <= 1;
  downloadsNextPage.disabled = page >= totalPages;
  downloadsPagination.classList.toggle('hidden', totalPages <= 1);
  
  downloadsResults.innerHTML = '';
  if (!pageSongs.length) {
    downloadsResults.innerHTML = '<p class="empty-state">No downloads found.</p>';
    return;
  }
  
  pageSongs.forEach(song => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-item';

    let thumb = song.thumbnail;
    if (!thumb) {
        const thumbnails = [
          '/assets/default download thumbnail_1.jpg',
          '/assets/default download thumbnail_2.jpg',
          '/assets/default download thumbnail_3.jpg'
        ];
        thumb = thumbnails[Math.floor(Math.random() * thumbnails.length)];
        song.thumbnail = thumb; // save it so it doesn't swap on re-renders
    }

    btn.innerHTML = `
      <img src="${thumb}" class="result-thumb" alt="Local">
      <div class="result-info">
        <h3>${song.title}</h3>
        <p>Local File</p>
      </div>
      <span class="result-play-btn"><i data-lucide="play"></i></span>
    `;
    btn.addEventListener('click', async () => {
       let src = song.path;
       if (window.Capacitor?.convertFileSrc) {
         src = window.Capacitor.convertFileSrc(src.startsWith('/') ? 'file://' + src : src);
       }
       const mockVideo = {
         id: song.path, title: song.title.replace(/\.[^/.]+$/, ''),
         channelTitle: 'Local Audio', thumbnail: thumb, url: src, durationSeconds: 0,
         isLocalThumb: thumb.includes('default download thumbnail') || thumb.includes('mock')
       };
       await selectVideo(mockVideo, { keepSearchOpen: false });
       hideDownloadsView();
       if (src.startsWith('mock/')) { setPlayerStatus('Mock file - wont play in browser'); return; }
       elements.audio.src = src;
       elements.audio.play().then(() => {
         setPlaying(true); setPlayerStatus(`Playing ${mockVideo.title}`);
       }).catch(e => { console.error(e); setPlayerStatus('Failed to play local file'); });
    });
    downloadsResults.appendChild(btn);
  });
  refreshIcons();
}

function showDownloadsView() {
  elements.playerView.classList.add('hidden');
  elements.searchView.classList.add('hidden');
  downloadsView.classList.remove('hidden');
  renderDownloadsPage(1, '');
}

function hideDownloadsView() {
  downloadsView.classList.add('hidden');
  elements.playerView.classList.remove('hidden');
}

downloadsTrigger?.addEventListener('click', showDownloadsView);
downloadsBackBtn?.addEventListener('click', hideDownloadsView);

let searchTimer;
downloadsSearchInput?.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderDownloadsPage(1, e.target.value), 250);
});

downloadsPrevPage?.addEventListener('click', () => {
  if (localDownloadsState.currentPage > 1) renderDownloadsPage(localDownloadsState.currentPage - 1, localDownloadsState.currentQuery);
});
downloadsNextPage?.addEventListener('click', () => {
  renderDownloadsPage(localDownloadsState.currentPage + 1, localDownloadsState.currentQuery);
});

const voiceControlBtn = document.getElementById('voice-control');
const voiceProgressDialog = document.getElementById('voice-progress-dialog');
const voiceProgressTitle = document.getElementById('voice-progress-title');
const voiceProgressMessage = document.getElementById('voice-progress-message');
const voiceHeardMessage = document.getElementById('voice-heard-message');
const voiceProgressClose = document.getElementById('voice-progress-close');
const voiceBotState = document.getElementById('voice-bot-state');
const voiceSession = window.MusicJPVoice?.VoiceCommandSession
  ? new window.MusicJPVoice.VoiceCommandSession(8000)
  : null;
let localSongCache = null;
let localSongCacheAt = 0;
let voiceProgressTimer = null;
let followUpVoiceListening = false;
let nativeVoiceActive = false;

let wakeWordCommandPending = false;
const voiceListenerStatus = document.getElementById('voice-listener-status');
const voiceListenerLabel = document.getElementById('voice-listener-label');
function setListenerStatus(active) {
  nativeVoiceActive = active;
  voiceListenerStatus?.classList.toggle('active', active);
  if (voiceListenerLabel) voiceListenerLabel.textContent = active ? 'Hands-free on' : 'Hands-free off';
  voiceControlBtn?.classList.toggle('listening', active);
}
voiceListenerStatus?.addEventListener('click', () => {
  const plugin = window.Capacitor?.Plugins?.VoiceControlPlugin;
  if (AppConfig.voiceListenerEnabled) {
    AppConfig.voiceListenerEnabled = false;
    plugin?.stopWakeWord?.();
    setListenerStatus(false);
  } else {
    AppConfig.voiceListenerEnabled = true;
    plugin?.startWakeWord?.().catch((error) => {
      AppConfig.voiceListenerEnabled = false;
      setListenerStatus(false);
      showVoiceProgress('Hands-free unavailable', error?.message || 'Could not start wake-word detection.');
    });
  }
});

let musicWasPlayingBeforeVoice = false;
function playAppWakeTone() {
  // Deliberately silent: Android SpeechRecognizer may already emit system
  // feedback tones. Avoid adding a second overlapping app-generated beep.
}

function showVoiceProgress(title, message, heard = '') {
  if (!voiceProgressDialog) return;
  clearTimeout(voiceProgressTimer);
  voiceProgressTitle.textContent = title;
  voiceProgressMessage.textContent = message;
  if (voiceBotState) {
    if (/heard|ready|listening/i.test(title)) voiceBotState.textContent = /heard/i.test(title) ? 'Heard' : 'Listening';
    else if (/finding|searching|checking|execut/i.test(title)) voiceBotState.textContent = 'Executing';
    else if (/now playing|playing|resumed|paused|stopped|updated/i.test(title)) voiceBotState.textContent = 'Complete';
    else if (/not recognized|no playable|failed|denied|unavailable/i.test(title)) voiceBotState.textContent = 'Needs help';
  }
  voiceHeardMessage.textContent = heard ? `Heard: "${heard}"` : '';
  voiceHeardMessage.classList.toggle('hidden', !heard);
  if (!voiceProgressDialog.open) voiceProgressDialog.showModal();
}

function closeVoiceProgress(delay = 3000) {
  clearTimeout(voiceProgressTimer);
  voiceProgressTimer = setTimeout(() => {
    if (voiceProgressDialog?.open) voiceProgressDialog.close();
  }, delay);
}

async function getFastDownloadedSongs() {
  if (!hasNativeBackend()) return [];
  const now = Date.now();
  if (localSongCache && now - localSongCacheAt < 30000) return localSongCache;
  const plugin = window.Capacitor.Plugins.LocalBackendPlugin;
  const response = plugin.getSavedSongsFast
    ? await plugin.getSavedSongsFast()
    : await plugin.getSavedSongs();
  localSongCache = response.songs || [];
  localSongCacheAt = now;
  return localSongCache;
}

async function handleVoiceCommand(command) {
  if (!voiceSession) return;
  console.info('[MusicJP voice] Received transcript:', command);
  const decision = voiceSession.accept(command);
  console.info('[MusicJP voice] Parsed decision:', decision);
  if (!decision.accepted && decision.requiresActivation) {
    console.info('[MusicJP voice] Ignored unactivated transcript:', command);
    return;
  }
  if (decision.activated) {
    playAppWakeTone();
    showVoiceProgress('Ready when you are', 'Say a command now. You have a few seconds.', command);
    closeVoiceProgress(8000);
    followUpVoiceListening = true;
    setTimeout(() => {
      if (followUpVoiceListening) startVoiceRecognition({ silentDialog: true });
    }, 250);
    return;
  }
  if (!decision.accepted) return;
  followUpVoiceListening = false;

  const parsed = decision.parsed;
  if (parsed.type === 'playLocalRandom') {
    showVoiceProgress('Finding a download', 'Looking through downloaded songs...', command);
    const songs = await getFastDownloadedSongs();
    console.info(`[MusicJP voice] Local scan returned ${songs.length} songs`);
    if (!songs.length) {
      showVoiceProgress('No downloads found', 'Add an MP3, M4A, AAC, WebM, or Opus file to Downloads.', command);
      closeVoiceProgress(3000);
      return;
    }
    const song = window.MusicJPVoice.chooseRandom(songs);
    let src = song.path;
    if (window.Capacitor?.convertFileSrc) {
      src = window.Capacitor.convertFileSrc(src.startsWith('/') ? `file://${src}` : src);
    }
    const local = {
      id: song.path,
      title: String(song.title || 'Downloaded song').replace(/\.[^/.]+$/, ''),
      channelTitle: 'Local Audio',
      thumbnail: song.thumbnail || '/assets/logo.svg',
      url: src,
      isLocalThumb: true
    };
    state.queue = songs.map((item) => ({
      id: item.path,
      title: String(item.title || 'Downloaded song').replace(/\.[^/.]+$/, ''),
      channelTitle: 'Local Audio',
      thumbnail: item.thumbnail || '/assets/logo.svg',
      url: window.Capacitor?.convertFileSrc
        ? window.Capacitor.convertFileSrc(item.path.startsWith('/') ? `file://${item.path}` : item.path)
        : item.path,
      isLocalThumb: true
    }));
    await selectVideo(local);
    elements.audio.src = src;
    await elements.audio.play();
    setPlaying(true);
    setPlayerStatus(`Playing ${local.title}`);
    showVoiceProgress('Now playing', local.title, command);
    closeVoiceProgress();
  } else if (parsed.type === 'playOnline') {
    showVoiceProgress('Searching online', parsed.query, command);
    const results = await searchVideos(parsed.query, { limit: 5, label: 'Voice search' });
    state.queue = results;
    if (!results.length) {
      showVoiceProgress('No playable result', `Could not find "${parsed.query}".`, command);
      closeVoiceProgress(3000);
      return;
    }
    const first = await window.MusicJPVoice.findFirstPlayable(results.slice(0, 2), async (result) => {
      try {
        result._voiceStreamUrl = await resolveStreamUrl(result.url);
        return true;
      } catch (error) {
        console.warn('[MusicJP voice] Skipping online candidate:', error);
        return false;
      }
    });
    if (!first) {
      showVoiceProgress('No playable result', `Could not play "${parsed.query}".`, command);
      closeVoiceProgress(3000);
      return;
    }
    await selectVideo(first);
    elements.audio.src = first._voiceStreamUrl;
    await elements.audio.play();
    setPlaying(true);
    setPlayerStatus(`Playing ${first.title}`);
    showVoiceProgress('Now playing', first.title, command);
    closeVoiceProgress();
  } else if (parsed.type === 'pause') {
    elements.audio.pause();
    setPlaying(false);
    setPlayerStatus('Paused');
    showVoiceProgress('Playback paused', 'Say MusicJP, resume to continue.', command);
    closeVoiceProgress();
  } else if (parsed.type === 'resume') {
    if (elements.audio.src) await elements.audio.play();
    setPlaying(true);
    showVoiceProgress('Playback resumed', state.selectedVideo?.title || 'Music is playing.', command);
    closeVoiceProgress();
  } else if (parsed.type === 'stop') {
    stopPlayback(true);
    showVoiceProgress('Playback stopped', 'You can ask MusicJP to play something.', command);
    closeVoiceProgress();
  } else if (parsed.type === 'next' || parsed.type === 'previous') {
    await playChosen(chooseAdjacent(parsed.type === 'next' ? 1 : -1));
    showVoiceProgress('Playback updated', parsed.type === 'next' ? 'Playing next song.' : 'Playing previous song.', command);
    closeVoiceProgress();
  } else {
    showVoiceProgress('Command not recognized', 'Try: play a song, or play from online Alan Walker.', command);
    closeVoiceProgress(3000);
  }
}

async function startVoiceRecognition(options = {}) {
  musicWasPlayingBeforeVoice = !elements.audio.paused && !elements.audio.ended;
  const nativeVoice = window.Capacitor?.Plugins?.VoiceControlPlugin;
  if (nativeVoice && !options.silentDialog) {
    if (nativeVoiceActive) return;
    showVoiceProgress('Listening', 'Say “MusicJP” and a command.');
    try {
      await nativeVoice.startSession();
      nativeVoiceActive = true;
      voiceControlBtn?.classList.add('listening');
      return;
    } catch (error) {
      showVoiceProgress('Voice unavailable', error?.message || 'Could not start native voice recognition.');
      closeVoiceProgress(3500);
      return;
    }
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showVoiceProgress('Voice unavailable', 'Android speech recognition is not available in this WebView.');
    closeVoiceProgress(3000);
    return;
  }
  const voicePermissions = window.Capacitor?.Plugins?.VoicePermissionPlugin;
  if (voicePermissions) {
    const permissionState = await voicePermissions.check();
    if (!permissionState.microphone) {
      showVoiceProgress('Microphone permission needed', 'Approve microphone access in the Android prompt.');
      const requested = await voicePermissions.request().catch(() => null);
      if (!requested?.microphone) {
        showVoiceProgress('Microphone permission denied', 'Allow Microphone permission in Android Settings, then tap the mic again.');
        closeVoiceProgress(3500);
        return;
      }
    }
  } else if (navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      showVoiceProgress('Microphone unavailable', `Could not start the microphone: ${error?.message || error?.name || 'unknown error'}`);
      closeVoiceProgress(3500);
      return;
    }
  }
  const recognition = new Recognition();
  recognition.lang = navigator.language || 'en-US';
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 3;
  recognition.onstart = () => {
    voiceControlBtn?.classList.add('listening');
  };
  recognition.onresult = (event) => {
    const heard = event.results[0][0]?.transcript || '';
    console.info('[MusicJP voice] Recognition result:', heard);
    showVoiceProgress('Heard you', heard, heard);
    const transcripts = [];
    for (let index = 0; index < event.results[0].length; index += 1) {
      transcripts.push(event.results[0][index].transcript);
    }
    const transcript = transcripts.find((item) => window.MusicJPVoice.parseVoiceCommand(item).activated)
      || transcripts[0];
    const command = wakeWordCommandPending ? `MusicJP ${transcript}` : transcript;
    wakeWordCommandPending = false;
    handleVoiceCommand(command).catch((error) => {
      showVoiceProgress('Voice command failed', error?.message || 'Could not complete the command.');
      closeVoiceProgress(3000);
    });
    setTimeout(() => {
      const parsed = window.MusicJPVoice.parseVoiceCommand(transcript);
      if (musicWasPlayingBeforeVoice
          && elements.audio.paused
          && parsed.type !== 'pause'
          && parsed.type !== 'stop') {
        elements.audio.play().catch(() => {});
        setPlaying(true);
      }
    }, 500);
  };
  recognition.onend = () => {
    voiceControlBtn?.classList.remove('listening');
    if (musicWasPlayingBeforeVoice && elements.audio.paused) {
      elements.audio.play().catch(() => {});
      setPlaying(true);
    }
  };
  recognition.onerror = (event) => {
    voiceControlBtn?.classList.remove('listening');
    if (musicWasPlayingBeforeVoice && elements.audio.paused) {
      elements.audio.play().catch(() => {});
      setPlaying(true);
    }
    showVoiceProgress(
      'Speech recognition stopped',
      event.error === 'not-allowed'
        ? 'Microphone permission is blocked. Allow it in Android Settings.'
        : `Speech recognition error: ${event.error}`
    );
    closeVoiceProgress(event.error === 'no-speech' ? 2200 : 3500);
  };
  recognition.start();
}

voiceControlBtn?.addEventListener('click', () => {
  if (nativeVoiceActive) {
    window.Capacitor?.Plugins?.VoiceControlPlugin?.stopSession?.();
    nativeVoiceActive = false;
    voiceControlBtn?.classList.remove('listening');
    setListenerStatus(false);
    showVoiceProgress('Voice control stopped', 'Tap the mic to listen again.');
    closeVoiceProgress(2200);
  } else {
    musicWasPlayingBeforeVoice = !elements.audio.paused && !elements.audio.ended;
    showVoiceProgress('Listening', 'Say “MusicJP” and a command.');
    startVoiceRecognition();
  }
});
voiceProgressClose?.addEventListener('click', () => {
  if (voiceProgressDialog?.open) voiceProgressDialog.close();
});

const voiceInfoBtn = document.getElementById('voice-info');
const voiceInfoDialog = document.getElementById('voice-info-dialog');
const voiceInfoClose = document.getElementById('voice-info-close');
voiceInfoBtn?.addEventListener('click', () => {
  if (!voiceInfoDialog) return;
  if (!voiceInfoDialog.open) voiceInfoDialog.showModal();
});
voiceInfoClose?.addEventListener('click', () => {
  if (voiceInfoDialog?.open) voiceInfoDialog.close();
});

const nativeVoicePlugin = window.Capacitor?.Plugins?.VoiceControlPlugin;
nativeVoicePlugin?.addListener?.('wakeWordEvent', ({ event, message }) => {
  if (event === 'listening') {
    setListenerStatus(true);
    showVoiceProgress('MusicJP hands-free', 'Say “MusicJP” to activate voice commands.');
  } else if (event === 'detected') {
    setListenerStatus(false);
    wakeWordCommandPending = true;
    showVoiceProgress('MusicJP activated', 'Listening for your command now.');
    musicWasPlayingBeforeVoice = !elements.audio.paused && !elements.audio.ended;
    nativeVoicePlugin.startSession?.().catch((error) => {
      wakeWordCommandPending = false;
      showVoiceProgress('Voice unavailable', error?.message || 'Could not start command recognition.');
    });
  } else if (event === 'error') {
    setListenerStatus(false);
    AppConfig.voiceListenerEnabled = false;
    showVoiceProgress('Wake word unavailable', message || 'Check the wake-word setup.');
    closeVoiceProgress(5000);
  }
});

nativeVoicePlugin?.addListener?.('voiceResult', ({ transcript, message, state: voiceState, errorCode }) => {
  if (voiceState === 'partial') {
    showVoiceProgress('Listening', 'Partial hearing...', transcript);
    return;
  }
  if (voiceState === 'state') {
    if (message === 'Listening') {
      nativeVoiceActive = true;
      musicWasPlayingBeforeVoice = !elements.audio.paused && !elements.audio.ended;
      voiceControlBtn?.classList.add('listening');
      setListenerStatus(true);
    }
    if (voiceState === 'state' && message?.includes('no speech match')) {
      nativeVoiceActive = false;
      voiceControlBtn?.classList.remove('listening');
      setListenerStatus(false);
      if (musicWasPlayingBeforeVoice && elements.audio.paused) {
        elements.audio.play().catch(() => {});
        setPlaying(true);
      }
      return;
    }
    if (message === 'Voice listening stopped' || message === 'No command heard') {
      nativeVoiceActive = false;
      voiceControlBtn?.classList.remove('listening');
      setListenerStatus(false);
      if (musicWasPlayingBeforeVoice && elements.audio.paused) {
        elements.audio.play().catch(() => {});
        setPlaying(true);
      }
    }
    return;
  }
  if (transcript) {
    console.info('[MusicJP native voice] Recognition result:', transcript);
    showVoiceProgress('Heard you', transcript, transcript);
    handleVoiceCommand(transcript).catch((error) => {
      showVoiceProgress('Voice command failed', error?.message || 'Could not complete the command.');
      closeVoiceProgress(3000);
    });
  } else if (voiceState === 'error') {
    showVoiceProgress('Speech recognition stopped', message || `Speech recognition error ${errorCode}`);
    closeVoiceProgress(3500);
  }
  if (voiceState === 'state' && message?.includes('Listening stopped')) {
    if (musicWasPlayingBeforeVoice && elements.audio.paused) {
      elements.audio.play().catch(() => {});
      setPlaying(true);
    }
  }
});

async function startDefaultVoiceListener() {
  if (!AppConfig.voiceListenerEnabled) {
    setListenerStatus(false);
    return;
  }
  const permissions = window.Capacitor?.Plugins?.VoicePermissionPlugin;
  if (permissions) {
    const state = await permissions.check();
    if (!state.microphone) {
      setListenerStatus(false);
      return;
    }
  }
  try {
    if (nativeVoiceActive) return;
    await window.Capacitor?.Plugins?.VoiceControlPlugin?.startWakeWord?.();
    nativeVoiceActive = true;
    setListenerStatus(true);
  } catch (error) {
    console.warn('[MusicJP voice] Default listener could not start:', error);
    setListenerStatus(false);
  }
}

setTimeout(startDefaultVoiceListener, 800);

const permissionDialog = document.getElementById('permission-dialog');
const permissionAllow = document.getElementById('permission-allow');

async function requestFirstLaunchPermissions() {
  const voicePermissions = window.Capacitor?.Plugins?.VoicePermissionPlugin;
  if (voicePermissions) {
    const permissionState = await voicePermissions.check();
    if (!permissionState.microphone) {
      await voicePermissions.request().catch(() => null);
    }
  }

  if (hasNativeBackend()) {
    try {
      await window.Capacitor.Plugins.LocalBackendPlugin.getSavedSongsFast();
    } catch (error) {
      console.warn('[MusicJP permissions] Music library permission was not granted:', error);
    }
  }

  if ('Notification' in window && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch (error) {
      console.warn('[MusicJP permissions] Notification permission was not granted:', error);
    }
  }
}

permissionAllow?.addEventListener('click', async () => {
  permissionDialog.close();
  await requestFirstLaunchPermissions();
  await startDefaultVoiceListener();
  showVoiceProgress('Permissions checked', 'Tap the mic, then say “MusicJP” and a command.');
  closeVoiceProgress(2500);
});

if (!localStorage.getItem('musicjpPermissionsRequested')) {
  localStorage.setItem('musicjpPermissionsRequested', 'true');
  setTimeout(() => {
    if (permissionDialog && !permissionDialog.open) permissionDialog.showModal();
  }, 500);
}

selectVideo(AppConfig.defaultSong, { keepSearchOpen: true });
preloadTrending();
updateProgressUi(0);



