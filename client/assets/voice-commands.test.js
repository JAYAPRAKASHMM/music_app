'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceCommand, chooseRandom, adjacent, findFirstPlayable } = require('./voice-commands');

test('parses playback commands and ordinary variations', () => {
  const cases = [
    ['Play a song', 'playLocalRandom'],
    ['play something please', 'playLocalRandom'],
    ['Play from online Daft Punk One More Time', 'playOnline'],
    ['search online for jazz piano', 'playOnline'],
    ['Stop the music', 'stop'],
    ['pause music', 'pause'],
    ['continue playing', 'resume'],
    ['skip track', 'next'],
    ['go back', 'previous'],
  ];
  for (const [spoken, expected] of cases) assert.equal(parseVoiceCommand(spoken).type, expected, spoken);
  assert.equal(parseVoiceCommand('Play from online Daft Punk One More Time').query, 'daft punk one more time');
  assert.equal(parseVoiceCommand('make me a sandwich').type, 'unknown');
});

test('random local selection handles empty libraries and chooses within bounds', () => {
  const songs = [{ id: 'one' }, { id: 'two' }];
  assert.equal(chooseRandom([], () => 0), null);
  assert.equal(chooseRandom(songs, () => 0).id, 'one');
  assert.equal(chooseRandom(songs, () => 0.99).id, 'two');
});

test('next and previous wrap through the active queue', () => {
  const songs = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  assert.equal(adjacent(songs, songs[0], -1).id, 'three');
  assert.equal(adjacent(songs, songs[2], 1).id, 'one');
  assert.equal(adjacent(songs, { id: 'missing' }, 1).id, 'one');
  assert.equal(adjacent([], songs[0], 1), null);
});

test('online playback selects the first playable result and skips failed results', async () => {
  const results = [{ id: 'blocked' }, { id: 'available' }, { id: 'later' }];
  const checked = [];
  const selected = await findFirstPlayable(results, async (item) => {
    checked.push(item.id);
    return item.id === 'available';
  });
  assert.equal(selected.id, 'available');
  assert.deepEqual(checked, ['blocked', 'available']);
  assert.equal(await findFirstPlayable(results, async () => false), null);
});
