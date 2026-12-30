'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVoiceCommand, VoiceCommandSession } = require('./voice-commands');

test('unactivated commands are ignored', () => {
  for (const spoken of ['play song', 'play music', 'pause', 'next']) {
    assert.equal(parseVoiceCommand(spoken).requiresActivation, true, spoken);
  }
});

test('standalone wake arms the next command', () => {
  const session = new VoiceCommandSession(8000);
  assert.equal(session.accept('MusicJP', 1000).activated, true);
  const command = session.accept('play song', 5000);
  assert.equal(command.accepted, true);
  assert.equal(command.parsed.type, 'playLocalRandom');
});

test('safe voice fallbacks', () => {
  assert.equal(parseVoiceCommand('MusicJP play Alan Walker Fade').type, 'playOnline');
  assert.equal(parseVoiceCommand('MusicJP play a song').type, 'playLocalRandom');
  assert.equal(parseVoiceCommand('MusicJP pause').type, 'pause');
  assert.equal(parseVoiceCommand('MusicJP resume').type, 'resume');
  assert.equal(parseVoiceCommand('MusicJP next').type, 'next');
  assert.equal(parseVoiceCommand('MusicJP previous').type, 'previous');
  assert.equal(parseVoiceCommand('MusicJP stop').type, 'stop');
});

test('combined wake and command executes immediately', () => {
  const session = new VoiceCommandSession(8000);
  const command = session.accept('MusicJP play a song', 1000);
  assert.equal(command.accepted, true);
  assert.equal(command.parsed.type, 'playLocalRandom');
});
