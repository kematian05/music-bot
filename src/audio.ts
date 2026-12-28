import { ChildProcess, execFile, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { count } from './health.js';

const run = promisify(execFile);

const COOKIES = join(process.env.DATA_DIR ?? 'data', 'cookies.txt');
const isYoutube = (t: string) => /^(ytm?search\d*:|https?:\/\/(www\.|music\.|m\.)?(youtube\.com|youtu\.be))/.test(t);

/**
 * yt-dlp flags for a target: a JS runtime for YouTube's challenges, plus the cookies file for YouTube only.
 * yt-dlp rewrites its cookie file on exit, so every process gets its own copy (call done() when it exits).
 */
function ytdlpFlags(target: string): { args: string[]; done: () => void } {
  const args = ['--js-runtimes', 'node'];
  if (!isYoutube(target) || !existsSync(COOKIES)) return { args, done: () => {} };
  const dir = mkdtempSync(join(tmpdir(), 'ytck-'));
  const copy = join(dir, 'cookies.txt');
  copyFileSync(COOKIES, copy);
  return { args: [...args, '--cookies', copy], done: () => rmSync(dir, { recursive: true, force: true }) };
}

const MAX_YTDLP = 4;
let active = 0;
const waiting: (() => void)[] = [];

/** Runs yt-dlp with the right flags for the target; at most MAX_YTDLP lookups run at once, the rest wait. */
async function ytdlp(target: string, args: string[], opts: { timeout: number; maxBuffer?: number }) {
  if (active >= MAX_YTDLP) await new Promise<void>((r) => waiting.push(r));
  else active++;
  const f = ytdlpFlags(target);
  try {
    return await run('yt-dlp', [...f.args, ...args], opts);
  } finally {
    f.done();
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

/** One short, Discord-sized message from a failed yt-dlp call. */
function ytError(e: unknown, prefix: string): Error {
  count('lookupFailures');
  const err = e as { stderr?: string; message: string };
  const last = (err.stderr || err.message).trim().split('\n').pop()!.slice(0, 300);
  return new Error(friendly(`${prefix}: ${last}`));
}

export const isUrl = (q: string): boolean => /^https?:\/\//i.test(q);

/** Adds a plain-language hint when YouTube is blocking the server. */
function friendly(msg: string): string {
  return /sign in to confirm|not a bot/i.test(msg)
    ? `${msg}\nYouTube is blocking this server. Upload fresh cookies (see README), or use SoundCloud.`
    : msg;
}

export interface Meta {
  title: string;
  url: string;
  duration: number | null;
  thumbnail: string | null;
  by: string;
}

/** yt-dlp prints fields joined with this; titles can contain "|" but not this. */
const SEP = '\x1f';
const PRINT = (...f: string[]) => f.join(SEP);

/** Builds a Meta from yt-dlp's printed fields; null when the line has no usable title/url. */
export function toMetaLine(title: string | undefined, url: string | undefined, dur: string | undefined, thumb: string | undefined, by: string): Meta | null {
  if (!title || !url?.startsWith('http')) return null;
  const d = Number.parseFloat(dur ?? '');
  return { title, url, duration: Number.isFinite(d) ? Math.floor(d) : null, thumbnail: thumb?.startsWith('http') ? thumb : null, by };
}

const PRIVATE_HOST = /^(localhost|.*\.(local|internal|localdomain)|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[.*\])/i;

/** Rejects links to this machine or private networks. shortcut: checks the host text only, not DNS results. */
export function assertPublicUrl(q: string): void {
  let u: URL;
  try { u = new URL(q); } catch { throw new Error('That is not a valid link'); }
  if (!/^https?:$/.test(u.protocol) || PRIVATE_HOST.test(u.hostname)) throw new Error('That link is not allowed');
}

const PRIVATE_IP = /^(::1?|f[cd]|fe80|::ffff:(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i;

/** Like assertPublicUrl, but also rejects hostnames that resolve to private addresses. shortcut: redirects are not followed, so a public host that redirects inward still passes. */
export async function assertPublicResolved(q: string): Promise<void> {
  assertPublicUrl(q);
  const host = new URL(q).hostname;
  if (isIP(host)) return;
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (addrs.some((a) => PRIVATE_IP.test(a.address))) throw new Error('That link is not allowed');
}

/**
 * Ask yt-dlp for the first match's details. Searches use a flat lookup, which skips YouTube's
 * slow JavaScript challenge (the audio step solves it once, when the track actually starts).
 */
export async function resolve(target: string, by: string): Promise<Meta> {
  const flat = /^(ytm?search|scsearch)\d*:/.test(target);
  try {
    const { stdout } = await ytdlp(target, [
      '--no-playlist', '--playlist-items', '1',
      ...(flat ? ['--flat-playlist'] : []),
      '--print', PRINT('%(title)s', flat ? '%(url)s' : '%(webpage_url)s', '%(duration)s', flat ? '%(thumbnails.-1.url)s' : '%(thumbnail)s'),
      target,
    ], { timeout: 30_000 });
    const [title, url, dur, thumb] = stdout.split('\n')[0].split(SEP);
    const meta = toMetaLine(title, url, dur, thumb, by);
    if (!meta) throw new Error('No results');
    return meta;
  } catch (e) {
    throw ytError(e, 'Could not load that');
  }
}

/** yt-dlp downloads the best audio, ffmpeg decodes it to raw PCM (also handles HLS streams). */
export function spawnAudio(
  url: string,
  startSec = 0,
  filter = '',
  lowPriority = false,
): { stream: Readable; kill: () => void; lastError: () => string } {
  const flags = ytdlpFlags(url);
  const args = [...flags.args, '-q', '--no-playlist', '-f', 'ba/b', '-o', '-', url];
  // Prefetching runs niced so it never competes with the track that is playing.
  const ytdlp = (lowPriority ? spawn('nice', ['-n', '19', 'yt-dlp', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  }) : spawn('yt-dlp', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  }));
  ytdlp.on('close', flags.done);
  let errText = '';
  ytdlp.stderr.on('data', (d: Buffer) => {
    errText = (errText + d.toString()).slice(-600);
  });
  const ffmpeg = spawn(
    'ffmpeg',
    ['-loglevel', 'error', ...(startSec > 0 ? ['-ss', String(startSec)] : []), '-i', 'pipe:0', '-vn', ...(filter ? ['-af', filter] : []), '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1'],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  );
  ytdlp.stdout.pipe(ffmpeg.stdin);
  // Ignore EPIPE when one side exits first (skip/stop).
  ytdlp.stdout.on('error', () => {});
  ffmpeg.stdin.on('error', () => {});
  const kill = () => {
    for (const p of [ytdlp, ffmpeg] as ChildProcess[]) if (!p.killed) p.kill('SIGKILL');
  };
  ffmpeg.on('close', kill);
  // A missing or busy binary must not crash the bot; end the stream so the track counts as failed.
  for (const p of [ytdlp, ffmpeg] as ChildProcess[]) {
    p.on('error', (e) => {
      errText = e.message;
      kill();
      ffmpeg.stdout!.destroy();
    });
  }
  const lastError = () => friendly(errText.trim().split('\n').filter(Boolean).pop()?.replace(/^ERROR:\s*/, '') ?? '');
  return { stream: ffmpeg.stdout, kill, lastError };
}

export const MAX_PLAYLIST = 100;

/** True for playlist/album/set links. A watch link that merely carries &list= stays a single track. */
export function isPlaylistUrl(q: string): boolean {
  if (!/^https?:\/\//.test(q)) return false;
  const u = new URL(q);
  if (/youtube\.com|youtu\.be/.test(u.hostname)) return u.pathname === '/playlist' && u.searchParams.has('list');
  return /\/(sets|albums|playlists?)\//.test(u.pathname + '/');
}

/** Lists a playlist's tracks without resolving each one (fast). */
export async function resolvePlaylist(url: string, by: string): Promise<{ title: string; tracks: Meta[] }> {
  try {
    const { stdout } = await ytdlp(url, [
      '--flat-playlist', '--playlist-end', String(MAX_PLAYLIST),
      '--print', PRINT('%(playlist_title)s', '%(title)s', '%(url)s', '%(duration)s', '%(thumbnails.-1.url)s'),
      url,
    ], { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 });
    const tracks: Meta[] = [];
    let title = 'Playlist';
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [pl, t, u, dur, thumb] = line.split(SEP);
      if (pl && pl !== 'NA') title = pl;
      const m = toMetaLine(t, u, dur, thumb, by);
      if (m) tracks.push(m);
    }
    if (!tracks.length) throw new Error('No tracks found');
    return { title, tracks };
  } catch (e) {
    throw ytError(e, 'Could not load that playlist');
  }
}

export interface SearchHit extends Meta {
  uploader: string;
}

/** Returns the top matches for a query without resolving each one. */
export async function search(query: string, source: 'yt' | 'sc', by: string, count = 5): Promise<SearchHit[]> {
  const prefix = source === 'sc' ? 'scsearch' : 'ytsearch';
  try {
    const { stdout } = await ytdlp(`${prefix}1:`, [
      '--flat-playlist',
      '--print', PRINT('%(title)s', '%(url)s', '%(duration)s', '%(uploader)s', '%(thumbnails.-1.url)s'),
      `${prefix}${count}:${query}`,
    ], { timeout: 30_000 });
    const hits: SearchHit[] = [];
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [title, url, dur, uploader, thumb] = line.split(SEP);
      const m = toMetaLine(title, url, dur, thumb, by);
      if (m) hits.push({ ...m, uploader: uploader && uploader !== 'NA' ? uploader : 'Unknown' });
    }
    return hits;
  } catch (e) {
    throw ytError(e, 'Search failed');
  }
}

/** YouTube's search suggestions for autocomplete; empty on any failure. */
export async function suggestions(query: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(2_000) },
    );
    const data = (await res.json()) as [string, string[]];
    return data[1] ?? [];
  } catch {
    return [];
  }
}

export const FILTERS = {
  off: { label: 'Off', af: '', speed: 1 },
  bassboost: { label: 'Bass boost', af: 'bass=g=9,alimiter=limit=0.95', speed: 1 },
  nightcore: { label: 'Nightcore', af: 'aresample=48000,asetrate=60000,aresample=48000', speed: 1.25 },
  vaporwave: { label: 'Vaporwave', af: 'aresample=48000,asetrate=38400,aresample=48000', speed: 0.8 },
  '8d': { label: '8D audio', af: 'apulsator=hz=0.125', speed: 1 },
  treble: { label: 'Treble boost', af: 'treble=g=8,alimiter=limit=0.95', speed: 1 },
  karaoke: { label: 'Karaoke', af: 'pan=stereo|c0=c0-c1|c1=c1-c0', speed: 1 },
  reverb: { label: 'Reverb', af: 'aecho=0.8:0.88:60:0.4', speed: 1 },
  speedup: { label: 'Speed 1.25x', af: 'atempo=1.25', speed: 1.25 },
} as const;
export type FilterName = keyof typeof FILTERS;

/** A YouTube "mix" track related to the given one, skipping anything in `exclude`. Null for non-YouTube tracks. */
export async function relatedTrack(from: Meta, exclude: string[]): Promise<Meta | null> {
  const id = /[?&]v=([\w-]{11})/.exec(from.url)?.[1];
  if (!id) return null;
  try {
    const { stdout } = await ytdlp(from.url, [
      '--flat-playlist', '--playlist-items', '2-12',
      '--print', PRINT('%(title)s', '%(url)s', '%(duration)s', '%(thumbnails.-1.url)s'),
      `https://www.youtube.com/watch?v=${id}&list=RD${id}`,
    ], { timeout: 30_000 });
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [title, url, dur, thumb] = line.split(SEP);
      const m = toMetaLine(title, url, dur, thumb, 'Autoplay');
      if (!m || exclude.includes(m.url)) continue;
      if (m.duration !== null && m.duration > 900) continue;
      return m;
    }
  } catch (e) {
    throw ytError(e, 'Could not find related tracks');
  }
  return null;
}

/** Strips "(Official Video)", "[HD]", "- Topic" etc. so lyric search matches. */
export function cleanTitle(t: string): string {
  return t
    .replace(/[\(\[][^)\]]*(official|video|audio|lyrics?|hd|hq|4k|visuali[sz]er|remaster)[^)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function lyrics(query: string): Promise<{ title: string; artist: string; text: string } | null> {
  const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error('Lyrics service is unavailable right now');
  const hits = (await res.json()) as { trackName: string; artistName: string; plainLyrics: string | null }[];
  const hit = hits.find((h) => h.plainLyrics);
  return hit ? { title: hit.trackName, artist: hit.artistName, text: hit.plainLyrics! } : null;
}
