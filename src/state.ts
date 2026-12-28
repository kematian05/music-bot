import { ChatInputCommandInteraction, Client, EmbedBuilder, GatewayIntentBits, PermissionFlagsBits, GuildMember, Message } from 'discord.js';
import { Meta, lyrics } from './audio.js';
import { GuildPlayer, MAX_QUEUE, Snapshot } from './player.js';
import { loadJson, saveJson } from './store.js';
import { castVote, countPlayed as bump, type Stats, type Votes } from './social.js';
import { nowPlaying } from './ui.js';

const rawToken = process.env.DISCORD_TOKEN;
if (!rawToken) throw new Error('DISCORD_TOKEN is not set');
export const token: string = rawToken;
export const guildId = process.env.GUILD_ID;

export const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
export const players = new Map<string, GuildPlayer>();


export function addedEmbed(author: string, title: string, url: string | null, desc: string, thumb: string | null, color = 0x57f287): EmbedBuilder {
  const e = new EmbedBuilder().setAuthor({ name: author }).setTitle(title).setDescription(desc).setColor(color);
  if (url) e.setURL(url);
  if (thumb) e.setThumbnail(thumb);
  return e;
}

export function needPlayer(guild: string): GuildPlayer {
  const p = players.get(guild);
  if (!p) throw new Error('Nothing is playing');
  return p;
}

/** Controls only work for people in the bot's voice channel. */
export function sameChannel(member: GuildMember | null | undefined, p: GuildPlayer): void {
  if (member?.voice.channelId !== p.channelId) throw new Error('Join the bot\'s voice channel to do that');
}

export type PlaylistStore = Record<string, Record<string, Meta[]>>;
export const playlists = loadJson<PlaylistStore>('playlists.json', {});

export function saveSessions(): void {
  const out: Record<string, Snapshot> = {};
  for (const [gid, p] of players) if (p.queue.length) out[gid] = p.snapshot();
  saveJson('sessions.json', out);
}

export async function restoreSessions(): Promise<void> {
  const saved = loadJson<Record<string, Snapshot>>('sessions.json', {});
  for (const [gid, snap] of Object.entries(saved)) {
    try {
      const guild = await client.guilds.fetch(gid);
      const channel = await guild.channels.fetch(snap.channelId);
      if (!channel?.isVoiceBased() || channel.members.filter((m) => !m.user.bot).size === 0) continue;
      const p = await GuildPlayer.create(channel, () => players.delete(gid));
      p.onPlayed = (m) => countPlayed(gid, m);
      players.set(gid, p);
      p.setVolume(snap.volume);
      p.loop = snap.loop;
      p.restore(snap.queue, snap.position);
      console.log(`restored ${snap.queue.length} tracks in ${guild.name}`);
    } catch (e) {
      console.error(`could not restore ${gid}:`, (e as Error).message);
    }
  }
}

export const settings = loadJson<Record<string, { djRole?: string; maxQueue?: number; perUser?: number; channelId?: string }>>('settings.json', {});

/** Commands that change what is playing for everyone; limited to the DJ role when one is set. */
export const DJ_ONLY = new Set(['filter', 'skip', 'stop', 'clear', 'remove', 'volume', 'shuffle', 'seek', 'replay', 'previous', 'move', 'skipto', 'autoplay']);
export const DJ_BUTTONS = new Set(['np_skip', 'np_stop', 'np_prev', 'np_shuffle', 'np_voldown', 'np_volup', 'np_filter']);

export function checkDj(member: GuildMember, p: GuildPlayer): void {
  const role = settings[member.guild.id]?.djRole;
  if (!role) return;
  if (member.roles.cache.has(role) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return;
  const humans = member.voice.channel?.members.filter((m) => !m.user.bot).size ?? 0;
  if (humans <= 1 && member.voice.channelId === p.channelId) return;
  throw new Error('Only the DJ role can do that');
}

export const stats = loadJson<Stats>('stats.json', { played: 0, guilds: {} });
export const countPlayed = (gid: string, m: Meta) => bump(stats, gid, m);

export const READ_ONLY = new Set(['nowplaying', 'queue', 'lyrics']);

/** Skip votes for the track that is playing; a new track starts a fresh count. */
export const votes = new Map<GuildPlayer, Votes>();

/** Registers a vote and skips once more than half of the listeners agree. Returns a status line. */
export function voteSkip(member: GuildMember, p: GuildPlayer): string {
  const url = p.current?.url;
  if (!url) throw new Error('Nothing is playing');
  const listeners = new Set(member.voice.channel?.members.filter((m) => !m.user.bot).keys());
  const r = castVote(votes.get(p), url, member.id, listeners);
  votes.set(p, r.votes);
  if (!r.passed) return `🗳 Skip votes: ${r.count}/${r.need}`;
  votes.delete(p);
  p.skip();
  return '⏭ Vote passed, skipped';
}

/** Keeps the panel message fresh until playback ends or the message disappears. */
export const panels = new Map<GuildPlayer, { timer: NodeJS.Timeout; msg: Message }>();

export function track(msg: Message, p: GuildPlayer): void {
  // One live panel per player, so repeated /nowplaying cannot pile up timers.
  const old = panels.get(p);
  if (old) {
    clearInterval(old.timer);
    if (old.msg.id !== msg.id) old.msg.delete().catch(() => {});
  }
  const stop = () => {
    clearInterval(timer);
    if (panels.get(p)?.timer === timer) panels.delete(p);
  };
  const timer = setInterval(async () => {
    const ui = nowPlaying(p);
    try {
      if (ui) await msg.edit(ui);
      else {
        await msg.edit({ embeds: [new EmbedBuilder().setDescription('⏹ Playback finished').setColor(0x747f8d)], components: [] });
        stop();
      }
    } catch {
      stop();
    }
  }, 5_000);
  panels.set(p, { timer, msg });
}

/** Posts the live panel once the first track has started. */
export async function startPanel(i: ChatInputCommandInteraction, p: GuildPlayer): Promise<void> {
  await new Promise((r) => setTimeout(r, 800));
  const ui = nowPlaying(p);
  if (ui) track(await i.followUp(ui), p);
}

/** Voice joins in progress, so two simultaneous /play calls share one player. */
export const joining = new Map<string, Promise<GuildPlayer>>();

export async function ensurePlayer(i: ChatInputCommandInteraction): Promise<GuildPlayer> {
  const gid = i.guildId!;
  let p = players.get(gid);
  if (p) sameChannel(i.member as GuildMember, p);
  else {
    const channel = (i.member as GuildMember).voice.channel;
    if (!channel) throw new Error('Join a voice channel first');
    let pending = joining.get(gid);
    if (!pending) {
      pending = GuildPlayer.create(channel, () => players.delete(gid)).then((created) => {
        created.onPlayed = (m) => countPlayed(gid, m);
      players.set(gid, created);
        return created;
      }).finally(() => joining.delete(gid));
      joining.set(gid, pending);
    }
    p = await pending;
    sameChannel(i.member as GuildMember, p);
  }
  const cfg = settings[gid];
  p.maxQueue = cfg?.maxQueue ?? MAX_QUEUE;
  p.perUser = cfg?.perUser ?? 0;
  const notices = i.channel?.isSendable() ? i.channel : null;
  if (notices) p.notify = (m) => void notices.send(m).catch(() => {});
  return p;
}
