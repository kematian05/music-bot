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
export function spawnAudio(url: string): { stream: Readable; kill: () => void } {
  const ytdlp = spawn('yt-dlp', ['-q', '--no-playlist', '-f', 'ba/b', '-o', '-', url], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const ffmpeg = spawn(
    'ffmpeg',
    ['-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1'],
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
  return { stream: ffmpeg.stdout, kill };
}
