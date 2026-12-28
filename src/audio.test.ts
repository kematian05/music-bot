import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicUrl, isPlaylistUrl } from './audio.js';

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
