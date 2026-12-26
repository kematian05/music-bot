import { execFile } from 'node:child_process';

let last = 0;

/** Runs `yt-dlp -U`. Throttled so repeated playback failures don't spam it. */
export function updateYtDlp(reason: string, minGapMs = 60 * 60_000): void {
  if (Date.now() - last < minGapMs) return;
  last = Date.now();
  execFile('yt-dlp', ['-U'], { timeout: 120_000 }, (err, stdout, stderr) => {
    const out = (stdout || stderr || err?.message || '').trim().split('\n').pop();
    console.log(`yt-dlp update (${reason}): ${out}`);
  });
}

export function scheduleYtDlpUpdates(): void {
  updateYtDlp('startup', 0);
  setInterval(() => updateYtDlp('daily', 0), 24 * 60 * 60_000).unref();
}
