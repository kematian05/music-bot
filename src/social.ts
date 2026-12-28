import type { Meta } from './audio.js';

export interface Votes { url: string; ids: Set<string> }

/** Records a vote for the playing track. Only voters still listening count. */
export function castVote(votes: Votes | undefined, url: string, voter: string, listeners: Set<string>): { votes: Votes; count: number; need: number; passed: boolean } {
  const v = votes?.url === url ? votes : { url, ids: new Set<string>() };
  v.ids.add(voter);
  const count = [...v.ids].filter((id) => listeners.has(id)).length;
  const need = Math.floor(listeners.size / 2) + 1;
  return { votes: v, count, need, passed: count >= need };
}

export type Stats = { played: number; guilds: Record<string, Record<string, { title: string; n: number }>> };

const MAX_TOP = 200;

export function countPlayed(stats: Stats, gid: string, m: Meta): void {
  stats.played++;
  const g = (stats.guilds[gid] ??= {});
  g[m.url] = { title: m.title, n: (g[m.url]?.n ?? 0) + 1 };
  // shortcut: keeps the 200 most played per server, so /stats top list is exact only for those; raise MAX_TOP if servers play more variety
  const keys = Object.keys(g);
  if (keys.length > MAX_TOP) delete g[keys.filter((k) => k !== m.url).sort((a, b) => g[a].n - g[b].n)[0]];
}

/** Adds a track to a favorites list. Returns a message for the user. */
export function addFavorite(list: Meta[], cur: Meta | undefined, by: string): string {
  if (!cur || list.some((t) => t.url === cur.url)) return '❤ Already in your Favorites';
  if (list.length >= 100) return '⚠️ Favorites is full (100 tracks)';
  const { title, url, duration, thumbnail } = cur;
  list.push({ title, url, duration, thumbnail, by });
  return '❤ Saved to Favorites. Play it with `/playlist play Favorites`';
}
