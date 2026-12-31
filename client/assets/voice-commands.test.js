'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

test('player bootstrap listener status is declared at top level', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const renderStart = source.indexOf('function renderResults(items)');
  const renderEnd = source.indexOf('function parseIsoDuration', renderStart);
  assert.ok(renderStart >= 0 && renderEnd > renderStart);
  const renderBody = source.slice(renderStart, renderEnd);
  assert.doesNotMatch(renderBody, /function setListenerStatus/);
  assert.match(source, /function setListenerStatus\\(active\\)/);
  assert.match(source, /setListenerStatus\\(false\\);[\\s\\S]*selectVideo\\(AppConfig\\.defaultSong/);
});

test('wake phrase feedback is shown without automatically looping recognition', () => {
  const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.match(source, /MusicJP is ready/);
  assert.match(source, /Wake phrase detected/);
  assert.doesNotMatch(source, /setTimeout\\(\\(\\) => \\{\\s*if \\(followUpVoiceListening\\) startVoiceRecognition/);
});
