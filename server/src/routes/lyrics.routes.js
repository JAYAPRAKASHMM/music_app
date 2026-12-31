'use strict';

const express = require('express');
const { getLyrics, getProviderStatus } = require('../services/lyrics.service');

const router = express.Router();

router.get('/lyrics/providers', (_req, res) => {
  res.json(getProviderStatus());
});

router.get('/lyrics', async (req, res) => {
  const title = String(req.query.title || '').trim().slice(0, 240);
  const artist = String(req.query.artist || '').trim().slice(0, 160);
  const durationSeconds = Number(req.query.durationSeconds) || 0;

  if (!title) {
    return res.status(400).json({ code: 'INVALID_TRACK', error: 'A song title is required.' });
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 3600) {
    return res.status(400).json({ code: 'INVALID_DURATION', error: 'Song duration must be between 0 and 3600 seconds.' });
  }

  try {
    const lyrics = await getLyrics({ title, artistName: artist, durationSeconds });
    return res.json(lyrics);
  } catch (error) {
    const notFound = error.code === 'LYRICS_NOT_FOUND';
    const status = notFound ? 404 : 503;
    return res.status(status).json({
      code: error.code || 'LYRICS_LOOKUP_FAILED',
      error: error.message || 'Lyrics lookup failed.',
    });
  }
});

module.exports = router;
