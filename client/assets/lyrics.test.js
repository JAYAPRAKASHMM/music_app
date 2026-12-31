'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadLyricsApi() {
  const noop = () => {};
  const classList = { add: noop, remove: noop, toggle: noop };
  const element = {
    dataset: {},
    classList,
    addEventListener: noop,
    setAttribute: noop,
    replaceChildren: noop,
    querySelectorAll: () => [],
    appendChild: noop,
    scrollIntoView: noop,
  };
  const elements = new Map();
  const document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, { ...element });
      return elements.get(id);
    },
    createElement: () => ({ className: '', textContent: '', classList, scrollIntoView: noop }),
  };
  const context = { window: {}, document, URLSearchParams, fetch: async () => ({ ok: false }) };
  const source = fs.readFileSync(__dirname + '/lyrics.js', 'utf8');
  vm.runInNewContext(source, context);
  return context.window.MusicJPLyrics;
}

test('parses and sorts multiple LRC timestamps', () => {
  const { parseLrc } = loadLyricsApi();
  const lines = parseLrc('[00:12.50][00:13.5]Second\n[00:02.00]First');
  assert.deepEqual(Array.from(lines, (line) => line.time), [2, 12.5, 13.5]);
  assert.equal(lines[1].text, 'Second');
});

test('ignores metadata and malformed lines', () => {
  const { parseLrc } = loadLyricsApi();
  assert.equal(parseLrc('[ar:Artist]\nnot a timestamp\n[00:01.00]Hello').length, 1);
});

test('finds the active lyric line using binary search', () => {
  const { activeLineIndex } = loadLyricsApi();
  const lines = [{ time: 1 }, { time: 3 }, { time: 8 }];
  assert.equal(activeLineIndex(lines, 0), -1);
  assert.equal(activeLineIndex(lines, 3.2), 1);
  assert.equal(activeLineIndex(lines, 20), 2);
});
