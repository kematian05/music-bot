import { ChildProcess, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';

const run = promisify(execFile);

export interface Meta {
  title: string;
  url: string;
  duration: number | null;
  thumbnail: string | null;
  by: string;
}

/** Ask yt-dlp for the first match's details. */
export async function resolve(target: string, by: string): Promise<Meta> {
  try {
    const { stdout } = await run('yt-dlp', [
      '--no-playlist', '--playlist-items', '1',
      '--print', '%(title)s', '--print', '%(webpage_url)s',
      '--print', '%(duration)s', '--print', '%(thumbnail)s',
      target,
    ], { timeout: 30_000 });
    const [title, url, dur, thumb] = stdout.split('\n');
    if (!title || !url) throw new Error('No results');
    const duration = Number.parseFloat(dur);
    return {
      title,
      url,
      duration: Number.isFinite(duration) ? Math.floor(duration) : null,
      thumbnail: thumb?.startsWith('http') ? thumb : null,
      by,
    };
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    const last = (err.stderr ?? err.message).trim().split('\n').pop();
    throw new Error(`Could not load that: ${last}`);
  }
}

/** yt-dlp downloads the best audio, ffmpeg decodes it to raw PCM (also handles HLS streams). */
export function spawnAudio(url: string, startSec = 0): { stream: Readable; kill: () => void; lastError: () => string } {
  const ytdlp = spawn('yt-dlp', ['-q', '--no-playlist', '-f', 'ba/b', '-o', '-', url], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errText = '';
  ytdlp.stderr.on('data', (d: Buffer) => {
    errText = (errText + d.toString()).slice(-600);
  });
  const ffmpeg = spawn(
    'ffmpeg',
    ['-loglevel', 'error', ...(startSec > 0 ? ['-ss', String(startSec)] : []), '-i', 'pipe:0', '-vn', '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1'],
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
  const lastError = () => errText.trim().split('\n').filter(Boolean).pop()?.replace(/^ERROR:\s*/, '') ?? '';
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
    const { stdout } = await run('yt-dlp', [
      '--flat-playlist', '--playlist-end', String(MAX_PLAYLIST),
      '--print', '%(playlist_title)s|%(title)s|%(url)s|%(duration)s|%(thumbnails.-1.url)s',
      url,
    ], { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 });
    const tracks: Meta[] = [];
    let title = 'Playlist';
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [pl, t, u, dur, thumb] = line.split('|');
      if (pl && pl !== 'NA') title = pl;
      if (!u?.startsWith('http') || !t) continue;
      const d = Number.parseFloat(dur);
      tracks.push({ title: t, url: u, duration: Number.isFinite(d) ? Math.floor(d) : null, thumbnail: thumb?.startsWith('http') ? thumb : null, by });
    }
    if (!tracks.length) throw new Error('No tracks found');
    return { title, tracks };
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error(`Could not load that playlist: ${(err.stderr ?? err.message).trim().split('\n').pop()}`);
  }
}

export interface SearchHit extends Meta {
  uploader: string;
}

/** Returns the top matches for a query without resolving each one. */
export async function search(query: string, source: 'yt' | 'sc', by: string, count = 5): Promise<SearchHit[]> {
  const prefix = source === 'sc' ? 'scsearch' : 'ytsearch';
  try {
    const { stdout } = await run('yt-dlp', [
      '--flat-playlist',
      '--print', '%(title)s|%(url)s|%(duration)s|%(uploader)s|%(thumbnails.-1.url)s',
      `${prefix}${count}:${query}`,
    ], { timeout: 30_000 });
    const hits: SearchHit[] = [];
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [title, url, dur, uploader, thumb] = line.split('|');
      if (!title || !url?.startsWith('http')) continue;
      const d = Number.parseFloat(dur);
      hits.push({
        title, url, by,
        duration: Number.isFinite(d) ? Math.floor(d) : null,
        thumbnail: thumb?.startsWith('http') ? thumb : null,
        uploader: uploader && uploader !== 'NA' ? uploader : 'Unknown',
      });
    }
    return hits;
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error(`Search failed: ${(err.stderr ?? err.message).trim().split('\n').pop()}`);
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
