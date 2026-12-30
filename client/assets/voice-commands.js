(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicJPVoice = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  }

  function parseVoiceCommand(transcript, options = {}) {
    const original = String(transcript || '').trim();
    let text = normalize(original);
    const activation = /^(?:hey )?(?:musicjp|music(?: jp| jay pee| jaypee| j p)?)(?:\s+|$)/;
    const activated = activation.test(text);
    if (activated) text = text.replace(activation, '').trim();
    else if (!options.allowUnprefixed) return { type: 'unknown', activated: false, requiresActivation: true, transcript: original };

    if (!text) return activated
      ? { type: 'activation', activated: true, transcript: original }
      : { type: 'unknown', activated: false, transcript: original };

    const result = (type, extra = {}) => ({ type, activated, transcript: original, ...extra });
    if (/^(?:(?:please )?play|(?:please )?start)(?: (?:a|the|my|any))?(?: (?:song|track|music|something))?(?: please)?$/.test(text)
        || /^(?:song|music|random song|random music|play random)(?: please)?$/.test(text)) return result('playLocalRandom');

    const online = text.match(/^(?:play from online|play online|search online for|find online)\s+(.+)$/);
    if (online) return result('playOnline', { query: online[1].trim() });
    const naturalPlay = text.match(/^(?:play|find|search(?: for)?|put on)\s+(?:from\s+(?:the\s+)?internet\s+|online\s+|from\s+online\s+)?(.+)$/);
    if (naturalPlay && !naturalPlay[1].match(/^(?:a )?(?:song|track|music|something)$/)) {
      return result('playOnline', { query: naturalPlay[1].trim().replace(/\s+(?:please|now)$/i, '') });
    }
    if (/^(?:stop|stop music|stop the music|stop playback)$/.test(text)) return result('stop');
    if (/^(?:pause|pass|boss|pause music|pause the music)$/.test(text)) return result('pause');
    if (/^(?:resume|resume music|continue|continue playing|play again)$/.test(text)) return result('resume');
    if (/^(?:next|next song|next track|skip|skip song|skip track)$/.test(text)) return result('next');
    if (/^(?:previous|previous song|previous track|go back|play previous)$/.test(text)) return result('previous');
    return result('unknown');
  }

  function chooseRandom(items, random = Math.random) {
    if (!items || items.length === 0) return null;
    return items[Math.min(items.length - 1, Math.floor(random() * items.length))];
  }

  function adjacent(items, current, direction) {
    if (!items || items.length === 0) return null;
    const index = items.findIndex((item) => current?.id != null
      ? item.id === current.id
      : current?.url != null && item.url === current.url);
    if (index < 0) return items[0];
    const base = index;
    return items[(base + direction + items.length) % items.length];
  }

  async function findFirstPlayable(items, canPlay, maxAttempts = Infinity) {
    const candidates = (items || []).slice(0, Math.max(0, maxAttempts));
    for (let index = 0; index < candidates.length; index += 1) {
      if (await canPlay(candidates[index], index)) return candidates[index];
    }
    return null;
  }

  class VoiceCommandSession {
    constructor(windowMs = 8000) {
      this.windowMs = windowMs;
      this.armedUntil = 0;
    }

    accept(transcript, now = Date.now()) {
      const parsed = parseVoiceCommand(transcript, { allowUnprefixed: now < this.armedUntil });
      if (parsed.requiresActivation) return { accepted: false, requiresActivation: true, parsed };
      if (parsed.type === 'activation') {
        this.armedUntil = now + this.windowMs;
        return { accepted: false, activated: true, parsed };
      }
      if (!parsed.activated && now >= this.armedUntil) return { accepted: false, parsed };
      this.armedUntil = 0;
      return { accepted: true, parsed };
    }
  }

  return { parseVoiceCommand, chooseRandom, adjacent, findFirstPlayable, VoiceCommandSession };
});
