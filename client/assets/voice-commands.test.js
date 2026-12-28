'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceCommand, chooseRandom, adjacent, findFirstPlayable, VoiceCommandSession } = require('./voice-commands');

test('requires the MusicJP activation phrase and parses command variations', () => {
  const cases = [
    ['MusicJP, play a song', 'playLocalRandom'],
    ['Hey Music JP play something please', 'playLocalRandom'],
    ['MusicJP play from online Daft Punk One More Time', 'playOnline'],
    ['MusicJP search online for jazz piano', 'playOnline'],
    ['MusicJP stop the music', 'stop'],
    ['MusicJP pause music', 'pause'],
    ['MusicJP continue playing', 'resume'],
    ['MusicJP skip track', 'next'],
    ['MusicJP go back', 'previous'],
  ];
  for (const [spoken, expected] of cases) assert.equal(parseVoiceCommand(spoken).type, expected, spoken);
  assert.equal(parseVoiceCommand('MusicJP play from online Daft Punk One More Time').query, 'daft punk one more time');
  assert.equal(parseVoiceCommand('Stop').requiresActivation, true);
  assert.equal(parseVoiceCommand('Next').requiresActivation, true);
  assert.equal(parseVoiceCommand('MusicJP').type, 'activation');
  assert.equal(parseVoiceCommand('play a song', { allowUnprefixed: true }).type, 'playLocalRandom');
  assert.equal(parseVoiceCommand('MusicJP make me a sandwich').type, 'unknown');
});

test('requires activation and command in the same utterance', () => {
  const session = new VoiceCommandSession();
  assert.equal(session.accept('Stop', 1000).accepted, false);
  assert.equal(session.accept('MusicJP', 2000).activated, true);
  const separateCommand = session.accept('Next', 3000);
  assert.equal(separateCommand.accepted, false);
  const command = session.accept('MusicJP Next', 9000);
  assert.equal(command.accepted, true);
  assert.equal(command.parsed.type, 'next');
  assert.equal(session.accept('MusicJP stop', 9001).accepted, true);
  assert.equal(session.accept('background noise', 10000).accepted, false);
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
