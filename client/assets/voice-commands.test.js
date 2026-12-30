'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceCommand, chooseRandom, adjacent, findFirstPlayable, VoiceCommandSession } = require('./voice-commands');

test('requires the MusicJP activation phrase and parses command variations', () => {
  const cases = [
    ['MusicJP, play a song', 'playLocalRandom'],
    ['MusicJP, play song', 'playLocalRandom'],
    ['MusicJP, play music', 'playLocalRandom'],
    ['MusicJP, start music', 'playLocalRandom'],
    ['MusicJP, play Alan Walker Fade', 'playOnline'],
    ['Hey Music JP play something please', 'playLocalRandom'],
    ['MusicJP play from online Daft Punk One More Time', 'playOnline'],
    ['MusicJP search online for jazz piano', 'playOnline'],
    ['MusicJP stop the music', 'stop'],
    ['MusicJP pause music', 'pause'],
    ['MusicJP pass', 'pause'],
    ['MusicJP boss', 'pause'],
    ['MusicJP continue playing', 'resume'],
    ['MusicJP skip track', 'next'],
    ['MusicJP go back', 'previous'],
  ];
  for (const [spoken, expected] of cases) assert.equal(parseVoiceCommand(spoken).type, expected, spoken);
  assert.equal(parseVoiceCommand('MusicJP play from online Daft Punk One More Time').query, 'daft punk one more time');
  assert.equal(parseVoiceCommand('Stop').requiresActivation, true);
  assert.equal(parseVoiceCommand('Next').requiresActivation, true);
  assert.equal(parseVoiceCommand('pass').requiresActivation, true);
  assert.equal(parseVoiceCommand('boss').requiresActivation, true);
  assert.equal(parseVoiceCommand('MusicJP').type, 'activation');
  assert.equal(parseVoiceCommand('play a song', { allowUnprefixed: true }).type, 'playLocalRandom');
  assert.equal(parseVoiceCommand('play song').requiresActivation, true);
  assert.equal(parseVoiceCommand('play music').requiresActivation, true);
  assert.equal(parseVoiceCommand('MusicJP make me a sandwich').type, 'unknown');
});

test('requires activation, then accepts one command inside the short command window', () => {
  const session = new VoiceCommandSession(8000);
  assert.equal(session.accept('Stop', 1000).accepted, false);
  assert.equal(session.accept('MusicJP', 2000).activated, true);
  const command = session.accept('Next', 9000);
  assert.equal(command.accepted, true);
  assert.equal(command.parsed.type, 'next');
  assert.equal(session.accept('Stop', 9001).accepted, false);
  session.accept('MusicJP', 10000);
  const pass = session.accept('pass', 11000);
  assert.equal(pass.accepted, true);
  assert.equal(pass.parsed.type, 'pause');
  session.accept('MusicJP', 12000);
  const boss = session.accept('boss', 13000);
  assert.equal(boss.accepted, true);
  assert.equal(boss.parsed.type, 'pause');
  assert.equal(session.accept('Stop', 18000).accepted, false);
  assert.equal(session.accept('background noise', 18001).accepted, false);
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

test('online playback bounds stream extraction attempts', async () => {
  const results = [{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'four' }];
  const checked = [];
  const selected = await findFirstPlayable(results, async (item) => {
    checked.push(item.id);
    return false;
  }, 3);
  assert.equal(selected, null);
  assert.deepEqual(checked, ['one', 'two', 'three']);
});

test('temporary voice activity expires after three days and caps stored history', () => {
  const values = new Map();
  global.localStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const activity = require('./voice-activity');
  const now = Date.UTC(2026, 11, 28, 12);
  activity.record('command', 'Old entry', now - (4 * 24 * 60 * 60 * 1000));
  activity.record('command', 'Recent entry', now);
  const entries = activity.list(now);
  assert.deepEqual(entries.map((entry) => entry.message), ['Recent entry']);
  assert.equal(entries[0].day, '2026-12-28');
  activity.clear();
  assert.equal(activity.list(now).length, 0);
  delete global.localStorage;
});
