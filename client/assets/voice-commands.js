(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MusicJPVoice = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function parseVoiceCommand(transcript) {
    const text = String(transcript || '').trim().replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ');
    const normalized = text.toLocaleLowerCase().replace(/[.!?,]+/g, '').trim();
    if (!normalized) return { type: 'unknown', transcript: text };

    if (/^(stop|stop playing|stop the music|stop music|halt)( please)?$/.test(normalized)) return { type: 'stop', transcript: text };
    if (/^(pause|pause music|pause the music)( please)?$/.test(normalized)) return { type: 'pause', transcript: text };
    if (/^(resume|continue|continue playing|resume music|play music|unpause)( please)?$/.test(normalized)) return { type: 'resume', transcript: text };
    if (/^(next|next song|skip|skip song|skip track)( please)?$/.test(normalized)) return { type: 'next', transcript: text };
    if (/^(previous|previous song|last song|go back|back a song)( please)?$/.test(normalized)) return { type: 'previous', transcript: text };
    if (/^(play a song|play song|play something|play any song|random song)( please)?$/.test(normalized)) return { type: 'playLocalRandom', transcript: text };

    const online = normalized.match(/^(?:play from online|play online|search online for|play|find)\s+(.+?)(?:\s+(?:online|from online))?$/);
    if (online && online[1] && !/^(music|song|a song|something)$/.test(online[1].trim())) {
      return { type: 'playOnline', query: online[1].trim(), transcript: text };
    }
    return { type: 'unknown', transcript: text };
  }

  function chooseRandom(items, random = Math.random) {
    if (!Array.isArray(items) || items.length === 0) return null;
    return items[Math.floor(random() * items.length)];
  }

  function adjacent(items, current, direction) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const index = items.findIndex((item) => current && (
      (current.id != null && item.id === current.id) ||
      (current.url != null && item.url === current.url)
    ));
    if (index < 0) return direction < 0 ? items[items.length - 1] : items[0];
    return items[(index + direction + items.length) % items.length];
  }

  async function findFirstPlayable(items, canPlay) {
    for (const item of (Array.isArray(items) ? items : [])) {
      if (await canPlay(item)) return item;
    }
    return null;
  }

  return { parseVoiceCommand, chooseRandom, adjacent, findFirstPlayable };
});
