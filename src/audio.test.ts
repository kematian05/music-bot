import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicUrl, isPlaylistUrl, isUrl, toMetaLine } from './audio.js';
import { parseTime } from './ui.js';

test('watch link with list= is a single track, /playlist link is a playlist', () => {
  assert.equal(isPlaylistUrl('https://www.youtube.com/watch?v=abc&list=xyz'), false);
  assert.equal(isPlaylistUrl('https://www.youtube.com/playlist?list=xyz'), true);
});

test('private hosts are rejected', () => {
  for (const u of ['http://localhost:3000', 'http://169.254.169.254/x', 'http://192.168.1.2', 'file:///etc/passwd']) {
    assert.throws(() => assertPublicUrl(u), /not allowed/, u);
  }
  assert.doesNotThrow(() => assertPublicUrl('https://youtu.be/abc'));
});

test('only real links count as links', () => {
  assert.equal(isUrl('https://youtu.be/abc'), true);
  assert.equal(isUrl('httpie tutorial'), false);
});

test('parseTime accepts 90, 1:30, 1:02:03 and rejects bad input', () => {
  assert.equal(parseTime('90'), 90);
  assert.equal(parseTime('1:02:03'), 3723);
  assert.throws(() => parseTime('1:75'));
  assert.throws(() => parseTime('abc'));
});

test('toMetaLine drops lines without a usable url', () => {
  assert.equal(toMetaLine('t', 'NA', '10', 'NA', 'me'), null);
  assert.equal(toMetaLine('t', 'https://x.y/z', '10.5', 'NA', 'me')?.duration, 10);
});

import { isoSeconds } from './links.js';
test('isoSeconds', () => {
  assert.equal(isoSeconds('PT6M3S'), 363);
  assert.equal(isoSeconds('PT1H2M3S'), 3723);
  assert.equal(isoSeconds('x'), null);
});
