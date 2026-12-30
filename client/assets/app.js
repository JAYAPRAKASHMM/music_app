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
    get youtubeApiKey() { return localStorage.getItem('youtubeApiKey') || window.MONIFY_CONFIG.youtubeApiKey || ''; },
    set youtubeApiKey(val) { localStorage.setItem('youtubeApiKey', val); },
    get trendingQuery() { return getSaved().trendingQuery || window.MONIFY_CONFIG.trendingQuery || 'tamil trending songs'; },
    set trendingQuery(val) { const s = getSaved(); s.trendingQuery = val; save(s); },
    get trendingLimit() { return parseInt(getSaved().trendingLimit || window.MONIFY_CONFIG.trendingLimit || 50, 10); },
    set trendingLimit(val) { const s = getSaved(); s.trendingLimit = val; save(s); },
    get minDuration() { return parseInt(getSaved().minDuration || window.MONIFY_CONFIG.minDurationSeconds || 120, 10); },
    set minDuration(val) { const s = getSaved(); s.minDuration = val; save(s); },
    get quality() { return getSaved().quality || '128k'; },
    set quality(val) { const s = getSaved(); s.quality = val; save(s); },
    reset(key) { 
       const s = getSaved(); 
       if (key) { delete s[key]; } else { Object.keys(s).forEach(k => delete s[k]); }
       if (!key || key === 'youtubeApiKey') localStorage.removeItem('youtubeApiKey');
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
  voiceBtn: document.getElementById('voice-control'),
  voiceGuideBtn: document.getElementById('voice-guide'),
  voiceGuideDialog: document.getElementById('voice-guide-dialog'),
  voiceGuideCloseBtn: document.getElementById('voice-guide-close'),
  voiceStatus: document.getElementById('voice-command-status'),
  voiceStatusMessage: document.getElementById('voice-status-message'),
  voiceProgressDialog: document.getElementById('voice-progress-dialog'),
  voiceProgressTitle: document.getElementById('voice-progress-title'),
  voiceProgressMessage: document.getElementById('voice-progress-message'),
  voiceHeardMessage: document.getElementById('voice-heard-message'),
  voiceProgressCloseBtn: document.getElementById('voice-progress-close'),
  voiceActivityDialog: document.getElementById('voice-activity-dialog'),
  voiceActivityOpenBtn: document.getElementById('voice-activity-open'),
  voiceActivityCloseBtn: document.getElementById('voice-activity-close'),
  voiceActivityClearBtn: document.getElementById('voice-activity-clear'),
  voiceActivityList: document.getElementById('voice-activity-list'),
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
  nativeHasSource: false,
  nativeDurationSeconds: 0,
  voiceSessionActive: false,
  voicePlaybackPending: false,
  streamFallbackUrls: [],
  voiceStreamFallbackIndex: 0,
  voicePlaybackRequestedAt: 0,
  nativeLoadingStartedAt: 0,
  voiceOnlineStartedAt: 0,
  streamUrlCache: new Map(),
  streamUrlPromises: new Map(),
};
const voiceCommandSession = new window.MusicJPVoice.VoiceCommandSession(8000);
let voiceProgressTimer = null;
let lastVoiceTranscript = '';
let wakeAudioContext = null;
let lastWakeBeepAtMs = 0;
const downloadedSongIndex = new window.MusicJPLocalSongLibrary.LocalSongLibraryCache(async () => {
  const response = await window.Capacitor.Plugins.LocalBackendPlugin.getSavedSongsFast();
  return response.songs || [];
});
window.MusicJPActivity?.list();

function logVoiceActivity(type, message) {
  try { window.MusicJPActivity?.record(type, message); }
  catch (error) { console.warn('Could not write local voice activity:', error); }
}

function playWakeBeep() {
  const now = Date.now();
  if (now - lastWakeBeepAtMs < 60000) return;
  lastWakeBeepAtMs = now;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    wakeAudioContext ||= new AudioContext();
    if (wakeAudioContext.state === 'suspended') wakeAudioContext.resume().catch(() => {});
    const oscillator = wakeAudioContext.createOscillator();
    const gain = wakeAudioContext.createGain();
    oscillator.frequency.value = 880;
    oscillator.type = 'sine';
    gain.gain.value = 0.40;
    gain.gain.setValueAtTime(0.40, wakeAudioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, wakeAudioContext.currentTime + 0.14);
    oscillator.connect(gain);
    gain.connect(wakeAudioContext.destination);
    oscillator.start();
    oscillator.stop(wakeAudioContext.currentTime + 0.14);
  } catch (error) {
    console.warn('[MusicJP voice] WebAudio wake beep failed:', error);
  }
}

function setVoiceStatus(message, kind = 'listening') {
  if (!elements.voiceStatus || !elements.voiceStatusMessage) return;
  elements.voiceStatusMessage.textContent = message;
  elements.voiceStatus.dataset.state = kind;
  elements.voiceStatus.classList.toggle('hidden', kind === 'off');
  elements.voiceBtn?.setAttribute('aria-pressed', String(state.voiceSessionActive));
  elements.voiceBtn?.setAttribute('aria-label', state.voiceSessionActive ? 'Turn off voice control' : 'Turn on voice control');
  if (elements.voiceBtn) elements.voiceBtn.title = state.voiceSessionActive ? 'Turn off voice control' : 'Turn on voice control';
}

function showVoiceProgress(title, message, kind = 'working', heard = lastVoiceTranscript) {
  if (!elements.voiceProgressDialog) return;
  clearTimeout(voiceProgressTimer);
  elements.voiceProgressTitle.textContent = title;
  elements.voiceProgressMessage.textContent = message;
  if (elements.voiceHeardMessage) {
    elements.voiceHeardMessage.textContent = heard ? `Heard: “${heard}”` : '';
    elements.voiceHeardMessage.classList.toggle('hidden', !heard);
  }
  elements.voiceProgressDialog.dataset.state = kind;
  if (!elements.voiceProgressDialog.open) {
    try {
      elements.voiceProgressDialog.showModal();
    } catch (error) {
      console.warn('[MusicJP voice] showModal failed; using open fallback:', error);
      elements.voiceProgressDialog.setAttribute('open', '');
    }
  }
}

function finishVoiceProgress(delay = 3500) {
  clearTimeout(voiceProgressTimer);
  voiceProgressTimer = setTimeout(() => {
    if (elements.voiceProgressDialog?.open) elements.voiceProgressDialog.close();
  }, delay);
}

function renderVoiceActivity() {
  const entries = window.MusicJPActivity?.list() || [];
  elements.voiceActivityList.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.className = 'voice-activity-empty';
    empty.textContent = 'No voice activity in the last three days.';
    elements.voiceActivityList.appendChild(empty);
    return;
  }
  let previousDay = '';
  for (const entry of entries) {
    if (entry.day !== previousDay) {
      previousDay = entry.day;
      const heading = document.createElement('li');
      heading.className = 'voice-activity-day';
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      heading.textContent = entry.day === today ? 'Today' : entry.day;
      elements.voiceActivityList.appendChild(heading);
    }
    const row = document.createElement('li');
    const time = document.createElement('time');
    time.dateTime = new Date(entry.at).toISOString();
    time.textContent = new Date(entry.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const detail = document.createElement('span');
    detail.textContent = entry.message;
    row.append(time, detail);
    elements.voiceActivityList.appendChild(row);
  }
}

function hasNativeBackend() {
  return !!window.Capacitor?.Plugins?.LocalBackendPlugin;
}

function getNativePlayback() {
  return window.Capacitor?.Plugins?.NativePlaybackPlugin || null;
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
  if (state.nativeDurationSeconds > 0) return state.nativeDurationSeconds;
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
  if (isLoading) setPlaying(false);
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

  if (!options.keepStatus) {
    setPlayerStatus('Ready to play');
  }
}

function renderResults(items) {
  elements.results.innerHTML = '';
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

async function fetchOnlineJson(url, label) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `${label} failed (HTTP ${response.status}).`);
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error(`${label} timed out after 12 seconds. Check your connection and try again.`);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function performNativeYoutubeSearch(query, maxResults = 20) {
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
    maxResults: String(Math.max(1, Math.min(20, maxResults))),
    videoEmbeddable: 'true',
    safeSearch: 'moderate',
  });
  const searchData = await fetchOnlineJson(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`, 'YouTube search');

  const videoIds = (searchData.items || []).map(i => i.id?.videoId).filter(Boolean);
  if (!videoIds.length) return [];

  // Step 2: Fetch Details (Duration)
  const detailsParams = new URLSearchParams({
    key: apiKey,
    id: videoIds.join(','),
    part: 'contentDetails,snippet',
    maxResults: String(videoIds.length),
  });
  const detailsData = await fetchOnlineJson(`${YOUTUBE_API_BASE}/videos?${detailsParams.toString()}`, 'YouTube video details');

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
    rawResults = await performNativeYoutubeSearch(query, options.limit || 20);
  } else {
    const data = await fetchOnlineJson(`${getApiBaseUrl()}/api/search?q=${encodeURIComponent(query)}&minDuration=${AppConfig.minDuration}`, 'Online search');
    rawResults = data.results || [];
  }

  const limit = options.limit || rawResults.length || 0;
  const results = rawResults.slice(0, limit).map((item) => {
    const cleanTitle = (item.title || '').replace(/\bvideo\b/gi, '').replace(/\s{2,}/g, ' ').trim();
    return { ...item, title: cleanTitle };
  });

  if (hasNativeBackend() && results.length) {
    const preloadCount = Math.min(3, results.length);
    Promise.all(results.slice(0, preloadCount).map(async (result) => {
      try {
        await resolveStreamUrl(result.url);
        logVoiceActivity('stream_prewarm', `Prewarmed stream for “${result.title}”`);
      } catch (error) {
        console.warn('[MusicJP performance] stream prewarm skipped:', result.title, error);
      }
    })).catch(() => {});
  }

  state.cache.set(normalizedQuery, results);

  if (options.cacheAsTrending) {
    state.trendingResults = results.slice(0, 10);
    localStorage.setItem('monify_trending', JSON.stringify(results));
    localStorage.setItem('monify_trending_time', Date.now().toString());
  }

  if (!options.skipRender) {
    state.searchResults = results;
    state.activeQueryLabel = options.label || 'Results';
    renderResults(results);
  }

  return results;
}

function renderSearchError(error) {
  const rawMessage = String(error?.message || 'Unknown search error');
  let message = `Online search failed: ${rawMessage}`;
  if (/api key is missing/i.test(rawMessage)) {
    message = 'Online search needs a YouTube API key. Go back to the player, open ⋯, then Config, and enter your key.';
  } else if (/quota|daily limit/i.test(rawMessage)) {
    message = 'YouTube search quota is exhausted. Try again after the quota resets.';
  } else if (/403|forbidden/i.test(rawMessage)) {
    message = 'YouTube rejected the search request. Check the API key and YouTube Data API settings in Config.';
  }
  elements.results.replaceChildren();
  const notice = document.createElement('p');
  notice.className = 'error-state';
  notice.textContent = message;
  elements.results.appendChild(notice);
  elements.searchCount.textContent = '';
}

function showSearchView() {
  if (!state.trendingResults.length) {
    try {
      const cached = localStorage.getItem('monify_trending');
      const cachedAt = Number(localStorage.getItem('monify_trending_time'));
      if (cached && cachedAt && Date.now() - cachedAt < 2 * 60 * 60 * 1000) {
        const results = JSON.parse(cached);
        if (Array.isArray(results)) {
          state.trendingResults = results;
          state.cache.set(AppConfig.trendingQuery.trim().toLowerCase(), results);
        }
      }
    } catch (error) {
      console.warn('Could not load cached trending songs:', error);
    }
  }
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
    renderSearchError(error);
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
    quality: activeQ ? activeQ.dataset.val : AppConfig.quality,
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
  return message.includes('page needs to be reloaded');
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

  const fallbackUrls = Array.isArray(result.fallbackUrls)
    ? result.fallbackUrls.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  return { url: trimmedUrl, fallbackUrls };
}

async function resolveStreamUrl(videoUrl) {
  const normalizedUrl = normalizeYoutubeUrl(videoUrl);
  const cached = state.streamUrlCache.get(normalizedUrl);
  if (cached && cached.expiresAt > Date.now()) {
    console.info('[MusicJP performance] stream URL reused from cache');
    logVoiceActivity('stream_cache', `Reused resolved stream URL for ${normalizedUrl}`);
    state.streamFallbackUrls = cached.fallbackUrls || [];
    return cached.url;
  }
  const pending = state.streamUrlPromises.get(normalizedUrl);
  if (pending) {
    console.info('[MusicJP performance] stream resolution reused in-flight request');
    return pending;
  }
  if (hasNativeBackend()) {
    const resolution = (async () => {
      try {
      const startedAt = Date.now();
      const resolved = await requestNativeStreamUrl(normalizedUrl);
      const url = typeof resolved === 'string' ? resolved : resolved.url;
      const fallbackUrls = typeof resolved === 'string' ? [] : (resolved.fallbackUrls || []);
      const elapsedMs = Date.now() - startedAt;
      console.info(`[MusicJP performance] native stream resolution took ${elapsedMs} ms`);
      logVoiceActivity('stream_resolve', `Native stream resolution took ${elapsedMs} ms`);
      state.streamUrlCache.set(normalizedUrl, { url, fallbackUrls, expiresAt: Date.now() + 10 * 60 * 1000 });
      state.streamFallbackUrls = fallbackUrls;
      return url;
      } catch (error) {
        if (shouldRetryNativeResolve(error)) {
          console.warn('Retrying transient native stream resolution failure:', error);
          await wait(250);
          const retried = await requestNativeStreamUrl(normalizedUrl);
          const url = typeof retried === 'string' ? retried : retried.url;
          const fallbackUrls = typeof retried === 'string' ? [] : (retried.fallbackUrls || []);
          state.streamFallbackUrls = fallbackUrls;
          state.streamUrlCache.set(normalizedUrl, { url, fallbackUrls, expiresAt: Date.now() + 10 * 60 * 1000 });
          return url;
        }
        console.error('LocalBackendPlugin getStreamUrl failed:', error);
        throw error;
      }
    })();
    state.streamUrlPromises.set(normalizedUrl, resolution);
    try {
      return await resolution;
    } finally {
      if (state.streamUrlPromises.get(normalizedUrl) === resolution) {
        state.streamUrlPromises.delete(normalizedUrl);
      }
    }
  }

  return buildMediaUrl('/api/stream');
}

async function startPlayback(resolvedOverride = null) {
  if (!state.selectedVideo) {
    return;
  }

  state.voiceStreamFallbackIndex = 0;
  setLoading(true);
  state.nativeDurationSeconds = 0;
  setPlayerStatus('Starting stream...');

  let waitingForNativePlayback = false;
  try {
    let nextSrc;
    if (state.selectedVideo.isLocalThumb) {
      if (state.selectedVideo.url.startsWith('mock/')) throw new Error('Mock file - wont play in browser');
      nextSrc = state.selectedVideo.nativePath || state.selectedVideo.url;
    } else {
      nextSrc = resolvedOverride || await resolveStreamUrl(state.selectedVideo.url);
    }

    if (!nextSrc) {
      throw new Error('Received empty stream URL');
    }

    const nativePlayer = getNativePlayback();
    if (nativePlayer) {
      await nativePlayer.play({
        url: nextSrc,
        title: state.selectedVideo.title || 'Unknown title',
        artist: state.selectedVideo.channelTitle || ''
      });
      state.nativeHasSource = true;
      waitingForNativePlayback = true;
      setPlayerStatus('Starting playback…');
      return true;
    } else {
      if (elements.audio.src !== nextSrc) elements.audio.src = nextSrc;
      await elements.audio.play();
    }
    setPlaying(true);
    setPlayerStatus(`Playing ${state.selectedVideo.title}`);
    logVoiceActivity('playing', `Playing ${state.selectedVideo.title || 'audio'}`);
    return true;
  } catch (error) {
    console.error('Playback failed:', error);
    stopPlayback(true, false);
    setPlayerStatus(error?.message || 'Playback failed. Try another song.');
    return false;
  } finally {
    if (!waitingForNativePlayback) setLoading(false);
  }
}

function stopPlayback(silent = false, stopNative = true) {
  state.nativeHasSource = false;
  if (stopNative && getNativePlayback()) {
    getNativePlayback().stop().catch((error) => console.error('Native stop failed:', error));
  }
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
  if (state.isLoading) return;
  if (!state.selectedVideo) {
    return;
  }

  if (getNativePlayback()) {
    if (!state.isPlaying && !state.nativeHasSource) {
      startPlayback();
      return;
    }
    const method = state.isPlaying ? 'pause' : 'resume';
    getNativePlayback()[method]().catch((error) => {
      console.error(`Native ${method} failed:`, error);
      setPlayerStatus('Playback control failed.');
    });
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
  return window.MusicJPVoice.adjacent(pool, state.selectedVideo, direction);
}

function chooseRandomTrending() {
  const pool = getPlaybackPool();
  if (!pool.length) {
    return null;
  }

  const candidates = pool.filter((item) => item.id !== state.selectedVideo?.id);
  return window.MusicJPVoice.chooseRandom(candidates.length ? candidates : pool);
}

async function playChosen(video, options = {}) {
  if (!video) {
    return;
  }

  if (options.queue) state.queue = options.queue;
  await selectVideo(video);
  return startPlayback(options.resolvedUrl || null);
}

function localTrack(song) {
  let src = song.path;
  if (window.Capacitor?.convertFileSrc && (src.startsWith('/') || src.startsWith('file://'))) {
    src = window.Capacitor.convertFileSrc(src.startsWith('/') ? `file://${src}` : src);
  }
  return {
    id: song.path,
    title: song.title.replace(/\.[^/.]+$/, ''),
    channelTitle: 'Local Audio',
    thumbnail: song.thumbnail || FALLBACK_THUMBNAIL,
    url: src,
    nativePath: song.path,
    durationSeconds: 0,
    isLocalThumb: true
  };
}

async function getDownloadedSongs(options = {}) {
  if (!hasNativeBackend()) throw new Error('Downloaded music is available in the Android app.');
  return downloadedSongIndex.get(options);
}

function invalidateDownloadedSongs() {
  downloadedSongIndex.invalidate();
}

async function warmLocalSongIndex() {
  if (!hasNativeBackend()) return;
  try {
    const permissions = await window.Capacitor.Plugins.VoiceControlPlugin?.checkVoicePermissions?.();
    if (permissions && !permissions.audio) return;
    const songs = await getDownloadedSongs();
    const lookup = downloadedSongIndex.lastLookup;
    const message = `Indexed ${songs.length} local songs via ${lookup.source} in ${lookup.elapsedMs} ms`;
    console.info('[MusicJP performance]', message);
    logVoiceActivity('library_index', message);
  } catch (error) {
    console.warn('Could not warm the local song index:', error);
  }
}

function voiceCommandLabel(parsed) {
  if (parsed.type === 'playLocalRandom') return 'Play a random downloaded song';
  if (parsed.type === 'playOnline') return `Play from online “${parsed.query}”`;
  if (parsed.type === 'previous') return 'Play the previous song';
  if (parsed.type === 'next') return 'Play the next song';
  return `${parsed.type[0].toUpperCase()}${parsed.type.slice(1)} playback`;
}

async function handleVoiceCommand(command) {
  lastVoiceTranscript = String(command || '').trim();
  const decision = voiceCommandSession.accept(command);
  const parsed = decision.parsed;
  if (!decision.accepted && decision.requiresActivation) {
    logVoiceActivity('ignored', `Heard “${command}”; no action without a MusicJP wake`);
    console.info('[MusicJP voice] Ignored unactivated transcript:', command);
    return;
  }
  if (decision.activated) {
    setVoiceStatus('MusicJP heard · waiting for command', 'awaiting');
    showVoiceProgress('Ready when you are', 'Say a command now. You have a few seconds.', 'awaiting', command);
    logVoiceActivity('wake_detected', `Heard “${command}”; waiting for command`);
    console.info('[MusicJP voice] Wake phrase detected:', command);
    playWakeBeep();
    finishVoiceProgress(8000);
    return;
  }
  if (!decision.accepted) return;
  if (parsed.type === 'unknown') {
    setVoiceStatus('Didn’t recognize that command', 'warning');
    showVoiceProgress('Command not recognized', 'I heard this, but it did not match a command. Try one from the guide.', 'warning', command);
    finishVoiceProgress(2200);
    logVoiceActivity('unrecognized', `Heard “${command}”; command not recognized`);
    return;
  }

  const understood = voiceCommandLabel(parsed);
  setVoiceStatus(`Understood: ${understood}`, 'understood');
  showVoiceProgress('Understood', understood, 'understood', command);
  logVoiceActivity('command', understood);

  if (parsed.type === 'stop') {
    stopPlayback();
    setVoiceStatus('Playback stopped', 'done');
    showVoiceProgress('Playback stopped', 'You can ask MusicJP to play something.', 'done');
    finishVoiceProgress();
    return;
  }
  if (parsed.type === 'pause') {
    if (getNativePlayback()) await getNativePlayback().pause();
    else elements.audio.pause();
    setPlaying(false);
    setPlayerStatus('Paused');
    setVoiceStatus('Playback paused', 'done');
    showVoiceProgress('Playback paused', 'Say MusicJP, resume to continue.', 'done');
    finishVoiceProgress();
    return;
  }
  if (parsed.type === 'resume') {
    if (getNativePlayback() && !state.nativeHasSource && state.selectedVideo) return startPlayback();
    if (getNativePlayback()) await getNativePlayback().resume();
    else if (elements.audio.src) await elements.audio.play();
    else if (state.selectedVideo) return startPlayback();
    setPlaying(true);
    setPlayerStatus(state.selectedVideo ? `Playing ${state.selectedVideo.title}` : 'Nothing is queued.');
    setVoiceStatus('Playback resumed', 'done');
    showVoiceProgress('Playback resumed', state.selectedVideo?.title || 'Music is playing.', 'done');
    finishVoiceProgress();
    return;
  }
  if (parsed.type === 'next' || parsed.type === 'previous') {
    if (getNativePlayback()) {
      await getNativePlayback()[parsed.type]();
    } else {
      await playChosen(chooseAdjacent(parsed.type === 'next' ? 1 : -1));
    }
    setVoiceStatus(parsed.type === 'next' ? 'Skipped to next song' : 'Moved to previous song', 'done');
    showVoiceProgress('Playback updated', parsed.type === 'next' ? 'Playing the next song.' : 'Playing the previous song.', 'done');
    finishVoiceProgress();
    return;
  }
  if (parsed.type === 'playLocalRandom') {
    const voiceCommandStartedAt = Date.now();
    setVoiceStatus('Looking through downloaded songs…', 'working');
    showVoiceProgress('Finding a download', 'Looking through your music library…', 'working');
    logVoiceActivity('library_search', 'Searching downloaded songs');
    const songs = await getDownloadedSongs();
    const lookup = downloadedSongIndex.lastLookup;
    logVoiceActivity('library_index', `Loaded ${songs.length} local songs via ${lookup.source} in ${lookup.elapsedMs} ms`);
    const queueStartedAt = Date.now();
    const queue = songs.map(localTrack);
    const queueBuildMs = Date.now() - queueStartedAt;
    if (!queue.length) {
      setPlayerStatus('No downloaded songs found in Downloads.');
      setVoiceStatus('No downloaded songs found', 'warning');
      showVoiceProgress('No downloads found', 'Download a song or try an online search.', 'warning');
      finishVoiceProgress(2400);
      return;
    }
    const chooseStartedAt = Date.now();
    const selectedSong = window.MusicJPVoice.chooseRandom(queue);
    const chooseMs = Date.now() - chooseStartedAt;
    logVoiceActivity('library_select', `Prepared ${queue.length} tracks in ${queueBuildMs} ms; random selection took ${chooseMs} ms`);
    state.voicePlaybackPending = Boolean(getNativePlayback());
    state.voicePlaybackRequestedAt = voiceCommandStartedAt;
    await playChosen(selectedSong, { queue });
    if (getNativePlayback() && state.voicePlaybackPending) {
      setVoiceStatus('Starting local playback…', 'working');
      showVoiceProgress('Starting playback', state.selectedVideo?.title || 'Downloaded song', 'working');
    } else if (!getNativePlayback()) {
      setVoiceStatus(`Playing ${state.selectedVideo?.title || 'a downloaded song'}`, 'done');
      showVoiceProgress('Now playing', state.selectedVideo?.title || 'Downloaded song', 'done');
      finishVoiceProgress();
    }
    return;
  }
  if (parsed.type === 'playOnline') {
    state.voiceOnlineStartedAt = Date.now();
    setVoiceStatus(`Searching online for “${parsed.query}”…`, 'working');
    showVoiceProgress('Searching online', parsed.query, 'working');
    logVoiceActivity('online_search', `Searching online for “${parsed.query}”`);
    const results = await searchVideos(parsed.query, { label: 'Voice search', limit: 5 });
    if (!results.length) {
      setPlayerStatus(`No playable results found for “${parsed.query}”.`);
      setVoiceStatus('No playable result found', 'warning');
      showVoiceProgress('No playable result', `Couldn’t play “${parsed.query}”.`, 'warning');
      finishVoiceProgress(2400);
      return;
    }
    state.queue = results;
    const candidates = results.slice(0, 2);
    const first = await window.MusicJPVoice.findFirstPlayable(candidates, async (result, index) => {
      showVoiceProgress('Checking playback', `Trying result ${index + 1} of ${candidates.length}: ${result.title}`, 'working', command);
      try {
        result._voiceStreamUrl = await resolveStreamUrl(result.url);
        return true;
      } catch (error) {
        console.warn('Skipping unplayable voice search result:', result.title, error);
        return false;
      }
    }, 2);
    if (!first) {
      setPlayerStatus(`No playable result found for “${parsed.query}”.`);
      setVoiceStatus('No playable result found', 'warning');
      showVoiceProgress('No playable result', `Couldn’t play “${parsed.query}”.`, 'warning');
      finishVoiceProgress(2400);
      return;
    }
    state.voicePlaybackPending = Boolean(getNativePlayback());
    state.voicePlaybackRequestedAt = state.voiceOnlineStartedAt || Date.now();
    await selectVideo(first);
    await startPlayback(first._voiceStreamUrl);
    if (!state.voicePlaybackPending) {
      setVoiceStatus(`Playing ${first.title}`, 'done');
      showVoiceProgress('Now playing', first.title, 'done');
      finishVoiceProgress();
    } else {
      setVoiceStatus('Starting online playback…', 'working');
      showVoiceProgress('Starting playback', first.title, 'working');
    }
    delete first._voiceStreamUrl;
  }
}

async function startVoiceInput() {
  try {
    const voicePlugin = window.Capacitor?.Plugins?.VoiceControlPlugin;
    if (voicePlugin) {
      if (state.voiceSessionActive) {
        await voicePlugin.stopSession();
        state.voiceSessionActive = false;
        setVoiceStatus('Voice control is off', 'off');
      } else {
        setVoiceStatus('Checking microphone and music permissions…', 'starting');
        const permission = await voicePlugin.requestVoicePermissions();
        if (!permission.microphone) {
          setVoiceStatus('Microphone permission is needed for voice commands.', 'error');
          logVoiceActivity('permission_denied', 'Microphone permission denied');
          return;
        }
        if (!permission.notifications) {
          setVoiceStatus('Allow notifications so Android can show when voice listening is active.', 'error');
          logVoiceActivity('permission_denied', 'Notification permission denied');
          return;
        }
        if (!permission.audio) {
          setVoiceStatus('Music library permission is off. Local song commands will not find downloads.', 'warning');
          logVoiceActivity('permission_denied', 'Music library permission denied');
        }
        await voicePlugin.startSession();
        state.voiceSessionActive = true;
        setVoiceStatus('Listening for MusicJP', 'listening');
        logVoiceActivity('session_started', 'Voice control started');
        warmLocalSongIndex();
      }
    } else if (window.SpeechRecognition || window.webkitSpeechRecognition) {
      setVoiceStatus('Listening for MusicJP', 'listening');
      const transcript = await new Promise((resolve, reject) => {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        const recognition = new Recognition();
        recognition.lang = navigator.language || 'en-US';
        recognition.onresult = (event) => resolve(event.results[0][0].transcript);
        recognition.onerror = (event) => reject(new Error(`Speech recognition failed: ${event.error}`));
        recognition.start();
      });
      await handleVoiceCommand(transcript);
    } else {
      throw new Error('Voice recognition is unavailable on this device.');
    }
  } catch (error) {
    console.error('Voice command failed:', error);
    setVoiceStatus(error.message || 'Voice recognition failed.', 'error');
  }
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
      invalidateDownloadedSongs();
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
  document.getElementById('config-api-key').value = AppConfig.youtubeApiKey || '';
  const qualitySelect = document.getElementById('config-quality');
  if (qualitySelect) qualitySelect.value = AppConfig.quality;
  document.querySelectorAll('.qc-btn').forEach((button) => {
    button.classList.toggle('active', button.dataset.val === AppConfig.quality);
  });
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
  const apiKeyInput = document.getElementById('config-api-key');
  const apiKey = apiKeyInput.value.trim();
  const quality = document.getElementById('config-quality')?.value || AppConfig.quality;
  const saveButton = document.getElementById('save-settings-btn');

  if (!Number.isFinite(minD) || minD < 0) {
    showTopToast('Minimum duration must be zero or greater');
    return;
  }
  if (!tQ) {
    showTopToast('Trending search query cannot be empty');
    return;
  }
  if (!Number.isFinite(tL) || tL < 1) {
    showTopToast('Trending limit must be at least 1');
    return;
  }
  if (apiKey.includes('•')) {
    showTopToast('Enter the API key again before saving');
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = 'Saving...';
  try {
    AppConfig.minDuration = minD;
    AppConfig.trendingQuery = tQ;
    AppConfig.trendingLimit = tL;
    AppConfig.quality = quality;
    document.querySelectorAll('.qc-btn').forEach((button) => {
      button.classList.toggle('active', button.dataset.val === quality);
    });
    if (apiKey) AppConfig.youtubeApiKey = apiKey;
    else AppConfig.reset('youtubeApiKey');

    if (rawUrl && (rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be'))) {
      try {
        showTopToast('Resolving song metadata…');
        const res = await fetch(`${getApiBaseUrl()}/api/resolve?url=${encodeURIComponent(rawUrl)}`);
        const data = await res.json();
        if (res.ok && data.title) {
          AppConfig.defaultSong = {
            id: data.id || '', title: data.title, channelTitle: data.channelTitle || '',
            url: rawUrl, thumbnail: data.thumbnail || `https://img.youtube.com/vi/${data.id}/hqdefault.jpg`,
            durationSeconds: data.durationSeconds || 0, note: 'Saved from MusicJP config'
          };
        }
      } catch (error) {
        console.error('Default song resolve failed:', error);
      }
    }

    document.getElementById('settings-modal')?.classList.add('hidden');
    showTopToast('Settings saved');
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save Settings';
  }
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
elements.voiceBtn?.addEventListener('click', startVoiceInput);
elements.voiceGuideBtn?.addEventListener('click', () => elements.voiceGuideDialog?.showModal());
elements.voiceGuideCloseBtn?.addEventListener('click', () => elements.voiceGuideDialog?.close());
elements.voiceGuideDialog?.addEventListener('click', (event) => {
  if (event.target === elements.voiceGuideDialog) elements.voiceGuideDialog.close();
});
elements.voiceProgressCloseBtn?.addEventListener('click', () => elements.voiceProgressDialog?.close());
elements.voiceActivityOpenBtn?.addEventListener('click', () => {
  renderVoiceActivity();
  elements.voiceGuideDialog?.close();
  elements.voiceActivityDialog?.showModal();
});
elements.voiceActivityCloseBtn?.addEventListener('click', () => elements.voiceActivityDialog?.close());
elements.voiceActivityClearBtn?.addEventListener('click', () => {
  window.MusicJPActivity?.clear();
  renderVoiceActivity();
});
elements.downloadBtn.addEventListener('click', downloadSelectedVideo);
elements.recentBtn?.addEventListener('click', () => {
  elements.playerView.classList.add('hidden');
  elements.searchView.classList.remove('hidden');
  state.activeQueryLabel = 'Recently Played';
  renderResults(state.recentlyPlayed);
});
elements.prevBtn.addEventListener('click', () => {
  if (getNativePlayback()) getNativePlayback().previous().catch((error) => console.error('Previous failed:', error));
  else playChosen(chooseAdjacent(-1));
});
elements.nextBtn.addEventListener('click', () => {
  if (getNativePlayback()) getNativePlayback().next().catch((error) => console.error('Next failed:', error));
  else playChosen(chooseAdjacent(1));
});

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
    renderSearchError(error);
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
    const target = (Number(elements.progressSlider.value) / 100) * duration;
    if (getNativePlayback()) getNativePlayback().seek({ position: Math.round(target * 1000) });
    else elements.audio.currentTime = target;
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

function updateNativeProgress(positionMs, durationMs) {
  const duration = Math.max(0, durationMs / 1000);
  state.nativeDurationSeconds = duration;
  const current = Math.max(0, positionMs / 1000);
  const progress = duration > 0 ? Math.min((current / duration) * 100, 100) : 0;
  elements.progressSlider.value = progress;
  elements.progressSlider.style.setProperty('--progress', `${progress}%`);
  elements.currentTime.textContent = formatTime(current);
  elements.totalTime.textContent = formatTime(duration);
}

const nativePlayback = getNativePlayback();
if (nativePlayback?.addListener) {
  nativePlayback.addListener('playbackEvent', ({ event, position, duration, error }) => {
    if (event === 'progress') updateNativeProgress(position, duration);
    else if (event === 'loading') {
      state.nativeLoadingStartedAt = Date.now();
      setLoading(true);
    }
    else if (event === 'playing') {
      setLoading(false);
      setPlaying(true);
      setPlayerStatus(state.selectedVideo ? `Playing ${state.selectedVideo.title}` : 'Playing');
      if (state.voicePlaybackPending) {
        const totalMs = Date.now() - state.voicePlaybackRequestedAt;
        const playerMs = state.nativeLoadingStartedAt ? Date.now() - state.nativeLoadingStartedAt : totalMs;
        logVoiceActivity('playback_ready', `Voice playback ready in ${totalMs} ms (${playerMs} ms in native player startup)`);
        console.info(`[MusicJP performance] voice playback ready: total=${totalMs} ms player=${playerMs} ms`);
        state.voicePlaybackPending = false;
        setVoiceStatus(`Playing ${state.selectedVideo?.title || 'the selected song'}`, 'done');
        showVoiceProgress('Now playing', state.selectedVideo?.title || 'Selected song', 'done');
        finishVoiceProgress();
      }
    } else if (event === 'paused') {
      setLoading(false);
      setPlaying(false);
      if (state.selectedVideo) setPlayerStatus('Paused');
    } else if (event === 'stopped') {
      setLoading(false);
      setPlaying(false);
      state.nativeHasSource = false;
      state.nativeDurationSeconds = 0;
      updateNativeProgress(0, 0);
      setPlayerStatus('Ready to play');
    } else if (event === 'error') {
      setLoading(false);
      setPlaying(false);
      state.nativeHasSource = false;
      const nextFallback = state.streamFallbackUrls[state.voiceStreamFallbackIndex];
      if (nextFallback) {
        state.voiceStreamFallbackIndex += 1;
        console.warn('[MusicJP playback] Retrying alternate direct stream candidate');
        logVoiceActivity('playback_fallback', 'Retrying alternate direct audio stream');
        setLoading(true);
        getNativePlayback()?.play({
          url: nextFallback,
          title: state.selectedVideo?.title || 'Unknown title',
          artist: state.selectedVideo?.channelTitle || ''
        }).catch((retryError) => {
          console.error('[MusicJP playback] Alternate stream retry failed:', retryError);
        });
        return;
      }
      state.voiceStreamFallbackIndex = 0;
      setPlayerStatus(error || 'Playback failed. Try another song.');
      if (state.voicePlaybackPending) {
        state.voicePlaybackPending = false;
        logVoiceActivity('playback_error', error || 'Local playback failed');
        setVoiceStatus(error || 'Local playback failed.', 'error');
        showVoiceProgress('Playback failed', error || 'Local playback failed.', 'error');
        finishVoiceProgress(3500);
      }
    } else if (event === 'next' || event === 'ended') {
      playChosen(chooseAdjacent(1));
    } else if (event === 'previous') {
      playChosen(chooseAdjacent(-1));
    }
  });
}

const voicePlugin = window.Capacitor?.Plugins?.VoiceControlPlugin;
if (voicePlugin?.addListener) {
  voicePlugin.addListener('voiceResult', async ({ transcript }) => {
    try {
      if (transcript) await handleVoiceCommand(transcript);
    } catch (error) {
      console.error('Voice command execution failed:', error);
      setVoiceStatus(error?.message || 'Voice command failed.', 'error');
      showVoiceProgress('Command failed', error?.message || 'Voice command failed.', 'error');
      finishVoiceProgress(2500);
      logVoiceActivity('error', error?.message || 'Voice command failed');
    } finally {
      try {
        await voicePlugin.continueSession();
      } catch (error) {
        console.error('Could not resume foreground voice recognition:', error);
      }
    }
  });
  const handleAssistantRequest = async (query, prepareOnly = false) => {
    if (prepareOnly && query?.trim()) {
      await searchVideos(query.trim(), { skipRender: true, label: 'Assistant search' });
      logVoiceActivity('assistant_prepare', `Prepared search for “${query.trim()}”`);
      return;
    }
    const phrase = query?.trim()
      ? `MusicJP, play from online ${query.trim()}`
      : 'MusicJP, play a song';
    await handleVoiceCommand(phrase);
  };
  voicePlugin.addListener('assistantRequest', ({ query, prepareOnly }) => {
    handleAssistantRequest(query, prepareOnly).catch((error) => {
      console.error('Assistant playback request failed:', error);
      setVoiceStatus(error?.message || 'Assistant request failed.', 'error');
      showVoiceProgress('Assistant request failed', error?.message || 'Could not handle the request.', 'error');
      finishVoiceProgress(2500);
    });
  });
  voicePlugin.addListener('voiceError', ({ message, errorCode }) => {
    const detail = message || `Speech recognition encountered an error${Number.isFinite(errorCode) ? ` (Android ${errorCode})` : ''}.`;
    setVoiceStatus(detail, 'error');
    logVoiceActivity('error', detail);
  });
  voicePlugin.addListener('voiceSessionState', ({ state: sessionState, message }) => {
    state.voiceSessionActive = sessionState !== 'stopped';
    if (message) setVoiceStatus(message, sessionState === 'stopped' ? 'off' : 'listening');
  });
  voicePlugin.consumeAssistantRequest().then((request) => {
    if (request.available) {
      handleAssistantRequest(request.query, request.prepareOnly).catch((error) => {
        console.error('Assistant playback request failed:', error);
        showVoiceProgress('Assistant request failed', error?.message || 'Could not handle the request.', 'error');
        finishVoiceProgress(2500);
      });
    }
  }).catch((error) => console.warn('Could not read Assistant request:', error));
}

async function initializeAlwaysOnVoice() {
  const plugin = window.Capacitor?.Plugins?.VoiceControlPlugin;
  if (!plugin) return;
  const permissionPrompted = localStorage.getItem('musicjpVoicePermissionsRequested') === 'true';
  if (!permissionPrompted) {
    localStorage.setItem('musicjpVoicePermissionsRequested', 'true');
    await startVoiceInput();
    warmLocalSongIndex();
    return;
  }
  try {
    const permission = await plugin.checkVoicePermissions();
    if (!permission.microphone || !permission.notifications) {
      setVoiceStatus('Enable microphone and notification access to keep MusicJP voice control on.', 'warning');
      return;
    }
    await plugin.startSession();
    state.voiceSessionActive = true;
    setVoiceStatus('Listening for MusicJP', 'listening');
    logVoiceActivity('session_started', 'Voice control resumed automatically');
    warmLocalSongIndex();
  } catch (error) {
    state.voiceSessionActive = false;
    setVoiceStatus(error?.message || 'Voice control could not start.', 'error');
    logVoiceActivity('error', error?.message || 'Automatic voice startup failed');
  }
}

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
        const response = await window.Capacitor.Plugins.LocalBackendPlugin.getSavedSongs();
        localDownloadsState.allSongs = response.songs || [];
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
       const selected = { ...localTrack(song), thumbnail: thumb };
       await selectVideo(selected, { keepSearchOpen: false });
       hideDownloadsView();
       state.queue = localDownloadsState.allSongs.map(localTrack);
       if (selected.url.startsWith('mock/')) { setPlayerStatus('Mock file - wont play in browser'); return; }
       await startPlayback();
    });
    downloadsResults.appendChild(btn);
  });
  refreshIcons();
}

function showDownloadsView() {
  elements.playerView.classList.add('hidden');
  elements.searchView.classList.add('hidden');
  downloadsView.classList.remove('hidden');
  invalidateDownloadedSongs();
  localDownloadsState.allSongs = [];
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

selectVideo(AppConfig.defaultSong, { keepSearchOpen: true });
updateProgressUi(0);
initializeAlwaysOnVoice();



