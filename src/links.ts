import type { SpotifyResult } from './spotify.js';

const DEEZER = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d+)/;
const APPLE = /^https?:\/\/music\.apple\.com\/[a-z]{2}\/(album|playlist)\/[^/]+\/([^/?#]+)/;

/** Deezer and Apple Music links; like Spotify, each track is matched on YouTube when it starts. */
export const isLinkUrl = (q: string): boolean => DEEZER.test(q) || APPLE.test(q);
export const linkLabel = (q: string): string => (DEEZER.test(q) ? 'Deezer' : 'Apple Music');

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "PT6M3S" -> 363 */
export function isoSeconds(d?: string): number | null {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? '');
  return m && (m[1] || m[2] || m[3]) ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
}

const get = async (url: string, json: boolean) => {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} returned ${res.status}`);
  return json ? res.json() : res.text();
};

async function readDeezer(url: string): Promise<SpotifyResult> {
  const [, kind, id] = DEEZER.exec(url)! as unknown as ['', SpotifyResult['kind'], string];
  const main = await get(`https://api.deezer.com/${kind}/${id}`, true);
  if (main.error) throw new Error('Could not read that Deezer link');
  const list = kind === 'track' ? [main] : (await get(`https://api.deezer.com/${kind}/${id}/tracks?limit=100`, true)).data ?? [];
  const items = list.map((t: any) => ({
    query: clean(`${t.artist?.name ?? ''} ${t.title}`),
    title: clean(`${t.title} — ${t.artist?.name ?? ''}`),
    duration: t.duration ? Number(t.duration) : null,
  }));
  if (!items.length) throw new Error('That Deezer list is empty or private');
  return { kind, name: main.title ?? 'Deezer', thumbnail: main.cover_medium ?? main.album?.cover_medium ?? null, items };
}

async function readApple(url: string): Promise<SpotifyResult> {
  const html = (await get(url, false)) as string;
  const json = /<script id=schema:[\w-]+ type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1];
  if (!json) throw new Error('Could not read that Apple Music page');
  let d: any;
  try { d = JSON.parse(json); } catch { throw new Error('Could not read that Apple Music page'); }
  let tracks: any[] = d.tracks ?? d.track ?? [d];
  // album links with ?i=<song id> mean just that song
  const song = new URL(url).searchParams.get('i');
  const only = song ? tracks.filter((t) => String(t.url).endsWith(`/${song}`)) : [];
  if (only.length) tracks = only;
  const items = tracks.filter((t) => t.name).map((t) => {
    const artist = (t.byArtist ?? d.byArtist ?? []).map?.((a: any) => a.name).join(' ') ?? '';
    return { query: clean(`${artist} ${t.name}`), title: clean(`${t.name} — ${artist}`), duration: isoSeconds(t.duration) };
  });
  if (!items.length) throw new Error('That Apple Music link has no tracks');
  return { kind: items.length === 1 ? 'track' : (APPLE.exec(url)![1] as 'album' | 'playlist'), name: d.name ?? 'Apple Music', thumbnail: typeof d.image === 'string' ? d.image : null, items };
}

export const readLink = (url: string): Promise<SpotifyResult> => (DEEZER.test(url) ? readDeezer(url) : readApple(url));
