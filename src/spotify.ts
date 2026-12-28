import type { Meta } from './audio.js';

interface Entity {
  type: string;
  name?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  artists?: { name: string }[];
  coverArt?: { sources?: { url: string }[] };
  trackList?: { title: string; subtitle: string; duration?: number }[];
}

export interface SpotifyItem {
  /** What to search for on YouTube. */
  query: string;
  title: string;
  duration: number | null;
}

export interface SpotifyResult {
  kind: 'track' | 'playlist' | 'album';
  name: string;
  thumbnail: string | null;
  items: SpotifyItem[];
}

const LINK = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([A-Za-z0-9]+)/;

export const isSpotifyUrl = (q: string): boolean => LINK.test(q);

const clean = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

/** Reads title/artist info from Spotify's public embed page (no API key; at most the first ~50-100 tracks of a list). */
export async function readSpotify(url: string): Promise<SpotifyResult> {
  const m = LINK.exec(url);
  if (!m) throw new Error('Not a Spotify link');
  const [, kind, id] = m as unknown as ['', SpotifyResult['kind'], string];

  const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: { 'user-agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Spotify returned ${res.status} (is the playlist private?)`);
  const html = await res.text();
  const json = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html)?.[1];
  if (!json) throw new Error('Could not read that Spotify page');

  let e: Entity;
  try {
    e = JSON.parse(json).props.pageProps.state.data.entity as Entity;
  } catch {
    throw new Error('Spotify changed its page format; this link type may not work anymore');
  }
  const thumbnail = e.coverArt?.sources?.[0]?.url ?? null;

  if (kind === 'track') {
    const artist = e.artists?.map((a) => a.name).join(' ') ?? '';
    const title = e.title ?? e.name ?? '';
    return {
      kind, name: `${title} — ${artist}`.trim(), thumbnail,
      items: [{ query: clean(`${artist} ${title}`), title: clean(`${title} — ${artist}`), duration: e.duration ? Math.floor(e.duration / 1000) : null }],
    };
  }

  const items = (e.trackList ?? []).map((t) => ({
    query: clean(`${t.subtitle} ${t.title}`),
    title: clean(`${t.title} — ${t.subtitle}`),
    duration: t.duration ? Math.floor(t.duration / 1000) : null,
  }));
  if (!items.length) throw new Error('That Spotify list is empty or private');
  return { kind, name: e.name ?? e.title ?? 'Spotify', thumbnail, items };
}

/** Turns a Spotify item into a queue entry. The SoundCloud match happens when the track starts playing. */
export const toMeta = (item: SpotifyItem, thumbnail: string | null, by: string): Meta => ({
  title: item.title,
  url: `scsearch1:${item.query}`,
  duration: item.duration,
  thumbnail,
  by,
});
