'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, scoreTrack } = require('../services/lyrics.service');

test('normalizes punctuation and Latin diacritics for matching', () => {
  assert.equal(normalize('Bàtthà | Official Lyric Video'), 'battha');
});

test('preserves Tamil letters during normalization', () => {
  assert.equal(normalize('ஊரோட ஒத்த டான்'), 'ஊரோட ஒத்த டான்');
});

test('scores exact title and matching duration above weak candidates', () => {
  const exact = scoreTrack({ trackName: 'Ooroda Oththa Don', artistName: 'Sai Abhyankkar', duration: 225 }, 'Ooroda Oththa Don', 'Sai Abhyankkar', 225);
  const weak = scoreTrack({ trackName: 'Ooroda Don Remix', artistName: 'Unknown', duration: 400 }, 'Ooroda Oththa Don', 'Sai Abhyankkar', 225);
  assert.ok(exact > weak);
  assert.ok(exact >= 75);
});

test('rejects a same-title result with a clearly different credited artist', () => {
  const score = scoreTrack({ trackName: 'Test Song', artistName: 'Different Artist', duration: 180 }, 'Test Song', 'Expected Artist', 180);
  assert.ok(score < 75);
});
