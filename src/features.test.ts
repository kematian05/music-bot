import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { FILTERS, type Meta } from './audio.js';
import { GuildPlayer } from './player.js';
import { historyView, nowPlaying, queueView } from './ui.js';
import { isLinkUrl, readLink } from './links.js';

const meta = (n: number, by = 'u'): Meta => ({ title: `t${n}`, url: `https://x/${n}`, duration: 60, thumbnail: null, by });

/** A player on a fake voice connection with `n` tracks already queued (nothing is spawned). */
const made: GuildPlayer[] = [];
after(() => made.forEach((p) => p.destroy()));
function player(n: number): GuildPlayer {
  const conn = { subscribe() {}, on() {}, destroy() {}, state: { status: 'destroyed' } } as any;
  const p = new GuildPlayer(conn, 'c', () => {});
  made.push(p);
  p.queue.push(...Array.from({ length: n }, (_, i) => meta(i)));
  return p;
}
const titles = (p: GuildPlayer) => p.queue.map((m) => m.title).join();

test('move reorders upcoming tracks and rejects bad numbers', () => {
  const p = player(5);
  assert.equal(p.move(3, 1)?.title, 't3');
  assert.equal(titles(p), 't0,t3,t1,t2,t4');
  assert.equal(p.move(0, 2), undefined);
  assert.equal(p.move(1, 9), undefined);
  p.destroy();
});

test('skipTo drops the tracks in between and rejects bad numbers', () => {
  const p = player(5);
  assert.equal(p.skipTo(3)?.title, 't3');
  assert.equal(titles(p), 't0,t3,t4');
  assert.equal(p.skipTo(9), undefined);
  p.destroy();
});

test('queue size and per-person limits', () => {
  const p = player(3);
  p.maxQueue = 4;
  p.add(meta(9));
  assert.throws(() => p.add(meta(10)), /full/);
  p.maxQueue = 50;
  p.perUser = 2;
  assert.throws(() => p.add(meta(11)), /up to 2/);
  p.add({ ...meta(12), by: 'Autoplay' });
  p.add(meta(13, 'other'));
  p.destroy();
});

test('queueView pages through upcoming tracks', () => {
  const p = player(26);
  const last = queueView(p, 99);
  assert.match(last.embeds[0].data.footer!.text, /Page 3\/3/);
  const rows = last.components.map((c) => c.toJSON() as any);
  assert.equal(rows[0].components[0].options.length, 5);
  assert.equal(rows[1].components[1].disabled, true);
  assert.match(queueView(player(1), 0).embeds[0].data.description!, /Nothing up next/);
});

test('historyView lists newest first and offers a menu only when there is history', () => {
  const p = player(0);
  assert.equal(historyView(p).components.length, 0);
  p.history.push(meta(1), meta(2));
  const v = historyView(p);
  assert.match(v.embeds[0].data.description!, /`1\.` t2/);
  assert.equal((v.components[0].toJSON() as any).components[0].options.length, 2);
});

test('now playing panel has controls, up next and the current filter selected', () => {
  const p = player(2);
  p.filter = 'reverb';
  const ui = nowPlaying(p)!;
  const rows = ui.components.map((c) => c.toJSON() as any);
  const ids = rows.flatMap((r) => r.components.map((c: any) => c.custom_id));
  for (const id of ['np_shuffle', 'np_voldown', 'np_volup', 'np_vote', 'np_like', 'np_filter']) assert.ok(ids.includes(id), id);
  assert.equal(rows[2].components[0].options.find((o: any) => o.default).value, 'reverb');
  assert.equal(ui.embeds[0].data.fields![0].name, 'Up next');
  assert.ok(rows.every((r) => r.components.length <= 5));
});

test('every filter is a valid ffmpeg-safe entry the menu can show', () => {
  assert.ok(Object.keys(FILTERS).length <= 25);
  for (const f of Object.values(FILTERS)) assert.ok(f.label && f.speed > 0);
});

test('Deezer and Apple Music links are recognised', () => {
  assert.ok(isLinkUrl('https://www.deezer.com/en/album/302127'));
  assert.ok(isLinkUrl('https://music.apple.com/us/album/thriller/269572838?i=1'));
  assert.ok(!isLinkUrl('https://example.com/album/1'));
});

test('readLink parses Deezer and Apple Music responses', async () => {
  const real = globalThis.fetch;
  const ok = (body: unknown) => ({ ok: true, json: async () => body, text: async () => String(body) }) as Response;
  try {
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes('api.deezer.com/album/1/tracks')) return ok({ data: [{ title: 'A', duration: 10, artist: { name: 'X' } }] });
      if (String(url).includes('api.deezer.com')) return ok({ title: 'Alb', cover_medium: 'c' });
      const ld = { name: 'Alb', byArtist: [{ name: 'Y' }], image: 'i', tracks: [
        { name: 'S1', url: 'https://m/1', duration: 'PT1M5S' }, { name: 'S2', url: 'https://m/2', duration: 'PT2M' }] };
      return ok(`<script id=schema:music-album type="application/ld+json">${JSON.stringify(ld)}</script>`);
    }) as typeof fetch;

    const dz = await readLink('https://www.deezer.com/album/1');
    assert.deepEqual([dz.kind, dz.items[0].query, dz.items[0].duration], ['album', 'X A', 10]);

    const ap = await readLink('https://music.apple.com/us/album/alb/9');
    assert.deepEqual([ap.kind, ap.items.length, ap.items[0].query, ap.items[0].duration], ['album', 2, 'Y S1', 65]);

    const one = await readLink('https://music.apple.com/us/album/alb/9?i=2');
    assert.deepEqual([one.kind, one.items.length, one.items[0].title], ['track', 1, 'S2 — Y']);
  } finally {
    globalThis.fetch = real;
  }
});
