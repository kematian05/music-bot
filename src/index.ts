import {
  ActionRowBuilder,
  ButtonInteraction,
  ComponentType,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  PermissionFlagsBits,
  GuildMember,
  Message,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { FILTERS, assertPublicUrl, FilterName, Meta, MAX_PLAYLIST, cleanTitle, lyrics, isPlaylistUrl, isUrl, resolve, resolvePlaylist, search, suggestions } from './audio.js';
import { GuildPlayer, MAX_QUEUE, Snapshot } from './player.js';
import { loadJson, saveJson } from './store.js';
import { isSpotifyUrl, readSpotify, toMeta } from './spotify.js';
import { isLinkUrl, linkLabel, readLink } from './links.js';
import { startHealthServer } from './health.js';
import { scheduleYtDlpUpdates } from './update.js';
import { fmt, nowPlaying, parseTime, historyView, queueView } from './ui.js';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('DISCORD_TOKEN is not set');
const guildId = process.env.GUILD_ID;

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const players = new Map<string, GuildPlayer>();

const commands = [
  new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song or link (YouTube, SoundCloud, and anything yt-dlp supports)')
    .addStringOption((o) => o.setName('query').setDescription('Search or URL').setRequired(true).setAutocomplete(true))
    .addStringOption((o) =>
      o
        .setName('source')
        .setDescription('Where to search (default SoundCloud)')
        .addChoices({ name: 'YouTube', value: 'yt' }, { name: 'SoundCloud', value: 'sc' }),
    ),
  new SlashCommandBuilder()
    .setName('search')
    .setDescription('Search and pick one of the top 5 results')
    .addStringOption((o) => o.setName('query').setDescription('What to search for').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('source')
        .setDescription('Where to search (default SoundCloud)')
        .addChoices({ name: 'YouTube', value: 'yt' }, { name: 'SoundCloud', value: 'sc' }),
    ),
  new SlashCommandBuilder().setName('nowplaying').setDescription('Show the current track with a live progress bar'),
  new SlashCommandBuilder().setName('queue').setDescription('Show the queue'),
  new SlashCommandBuilder()
    .setName('seek')
    .setDescription('Jump to a time in the current track')
    .addStringOption((o) => o.setName('time').setDescription('e.g. 1:30, 90, 1:02:03').setRequired(true)),
  new SlashCommandBuilder().setName('replay').setDescription('Restart the current track'),
  new SlashCommandBuilder().setName('previous').setDescription('Go back to the previous track'),
  new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Your saved playlists')
    .addSubcommand((c) =>
      c.setName('save').setDescription('Save the current queue as a playlist')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true).setMaxLength(40)),
    )
    .addSubcommand((c) =>
      c.setName('play').setDescription('Queue one of your playlists')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((c) => c.setName('list').setDescription('Show your playlists'))
    .addSubcommand((c) =>
      c.setName('delete').setDescription('Delete a playlist')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true).setAutocomplete(true)),
    ),
  new SlashCommandBuilder()
    .setName('dj')
    .setDescription('Restrict skip/stop/volume/etc. to a role (server managers only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((c) =>
      c.setName('set').setDescription('Set the DJ role')
        .addRoleOption((o) => o.setName('role').setDescription('Role allowed to control the bot').setRequired(true)),
    )
    .addSubcommand((c) => c.setName('clear').setDescription('Remove the DJ role so everyone in the channel can control the bot'))
    .addSubcommand((c) => c.setName('show').setDescription('Show the current DJ role')),
  new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Server limits and command channel (server managers only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((c) =>
      c.setName('set').setDescription('Change one or more settings')
        .addIntegerOption((o) => o.setName('max_queue').setDescription('Max tracks in the queue').setMinValue(1).setMaxValue(500))
        .addIntegerOption((o) => o.setName('per_user').setDescription('Max queued tracks per person (0 = no limit)').setMinValue(0).setMaxValue(500))
        .addChannelOption((o) => o.setName('channel').setDescription('Only allow music commands in this channel').addChannelTypes(ChannelType.GuildText)),
    )
    .addSubcommand((c) => c.setName('reset').setDescription('Remove the limits and the channel restriction'))
    .addSubcommand((c) => c.setName('show').setDescription('Show the current settings')),
  new SlashCommandBuilder().setName('stats').setDescription('Uptime, servers, tracks played and this server\'s top tracks'),
  new SlashCommandBuilder()
    .setName('radio')
    .setDescription('Start an endless station from a song, artist or genre (YouTube)')
    .addStringOption((o) => o.setName('query').setDescription('Song, artist or genre').setRequired(true)),
  new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Show lyrics for the current track or a search')
    .addStringOption((o) => o.setName('song').setDescription('Song name (default: current track)')),
  new SlashCommandBuilder().setName('autoplay').setDescription('When the queue ends, keep playing related songs (YouTube)'),
  new SlashCommandBuilder()
    .setName('filter')
    .setDescription('Apply an audio effect to the current and next tracks')
    .addStringOption((o) =>
      o.setName('effect').setDescription('Effect').setRequired(true)
        .addChoices(...Object.entries(FILTERS).map(([value, f]) => ({ name: f.label, value }))),
    ),
  new SlashCommandBuilder().setName('skip').setDescription('Skip the current track'),
  new SlashCommandBuilder().setName('pause').setDescription('Pause playback'),
  new SlashCommandBuilder().setName('resume').setDescription('Resume playback'),
  new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Set the volume (0-200%)')
    .addIntegerOption((o) => o.setName('percent').setDescription('0-200').setMinValue(0).setMaxValue(200).setRequired(true)),
  new SlashCommandBuilder().setName('loop').setDescription('Loop the queue: finished tracks go back to the end'),
  new SlashCommandBuilder().setName('shuffle').setDescription('Shuffle the upcoming tracks'),
  new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Remove a track from the queue by its number')
    .addIntegerOption((o) => o.setName('number').setDescription('Number shown in /queue').setMinValue(1).setRequired(true)),
  new SlashCommandBuilder()
    .setName('move')
    .setDescription('Move an upcoming track to another position')
    .addIntegerOption((o) => o.setName('from').setDescription('Current number in /queue').setMinValue(1).setRequired(true))
    .addIntegerOption((o) => o.setName('to').setDescription('New number').setMinValue(1).setRequired(true)),
  new SlashCommandBuilder()
    .setName('skipto')
    .setDescription('Skip ahead to a track in the queue')
    .addIntegerOption((o) => o.setName('number').setDescription('Number shown in /queue').setMinValue(1).setRequired(true)),
  new SlashCommandBuilder().setName('history').setDescription('Show recently played tracks and queue them again'),
  new SlashCommandBuilder().setName('voteskip').setDescription('Vote to skip; skips when most listeners agree'),
  new SlashCommandBuilder().setName('clear').setDescription('Clear the upcoming tracks (keeps the current one)'),
  new SlashCommandBuilder().setName('stop').setDescription('Stop playback, clear the queue and leave'),
].map((c) => c.toJSON());

function addedEmbed(author: string, title: string, url: string | null, desc: string, thumb: string | null, color = 0x57f287): EmbedBuilder {
  const e = new EmbedBuilder().setAuthor({ name: author }).setTitle(title).setDescription(desc).setColor(color);
  if (url) e.setURL(url);
  if (thumb) e.setThumbnail(thumb);
  return e;
}

function needPlayer(guild: string): GuildPlayer {
  const p = players.get(guild);
  if (!p) throw new Error('Nothing is playing');
  return p;
}

/** Controls only work for people in the bot's voice channel. */
function sameChannel(member: GuildMember | null | undefined, p: GuildPlayer): void {
  if (member?.voice.channelId !== p.channelId) throw new Error('Join the bot\'s voice channel to do that');
}

type PlaylistStore = Record<string, Record<string, Meta[]>>;
const playlists = loadJson<PlaylistStore>('playlists.json', {});

function saveSessions(): void {
  const out: Record<string, Snapshot> = {};
  for (const [gid, p] of players) if (p.queue.length) out[gid] = p.snapshot();
  saveJson('sessions.json', out);
}

async function restoreSessions(): Promise<void> {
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

const settings = loadJson<Record<string, { djRole?: string; maxQueue?: number; perUser?: number; channelId?: string }>>('settings.json', {});

/** Commands that change what is playing for everyone; limited to the DJ role when one is set. */
const DJ_ONLY = new Set(['filter', 'skip', 'stop', 'clear', 'remove', 'volume', 'shuffle', 'seek', 'replay', 'previous', 'move', 'skipto']);
const DJ_BUTTONS = new Set(['np_skip', 'np_stop', 'np_prev', 'np_shuffle', 'np_voldown', 'np_volup', 'np_filter']);

function checkDj(member: GuildMember, p: GuildPlayer): void {
  const role = settings[member.guild.id]?.djRole;
  if (!role) return;
  if (member.roles.cache.has(role) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return;
  const humans = member.voice.channel?.members.filter((m) => !m.user.bot).size ?? 0;
  if (humans <= 1 && member.voice.channelId === p.channelId) return;
  throw new Error('Only the DJ role can do that');
}

const stats = loadJson<{ played: number; guilds: Record<string, Record<string, { title: string; n: number }>> }>('stats.json', { played: 0, guilds: {} });

function countPlayed(gid: string, m: Meta): void {
  stats.played++;
  const g = (stats.guilds[gid] ??= {});
  g[m.url] = { title: m.title, n: (g[m.url]?.n ?? 0) + 1 };
  // shortcut: keeps the 200 most played per server, enough for a top list
  const keys = Object.keys(g);
  if (keys.length > 200) delete g[keys.sort((a, b) => g[a].n - g[b].n)[0]];
}

const READ_ONLY = new Set(['nowplaying', 'queue', 'lyrics']);

/** Skip votes for the track that is playing; a new track starts a fresh count. */
const votes = new Map<GuildPlayer, { url: string; ids: Set<string> }>();

/** Registers a vote and skips once more than half of the listeners agree. Returns a status line. */
function voteSkip(member: GuildMember, p: GuildPlayer): string {
  const url = p.current?.url;
  if (!url) throw new Error('Nothing is playing');
  let v = votes.get(p);
  if (!v || v.url !== url) votes.set(p, (v = { url, ids: new Set() }));
  v.ids.add(member.id);
  const humans = member.voice.channel?.members.filter((m) => !m.user.bot).size ?? 1;
  const need = Math.floor(humans / 2) + 1;
  if (v.ids.size >= need) {
    votes.delete(p);
    p.skip();
    return '⏭ Vote passed, skipped';
  }
  return `🗳 Skip votes: ${v.ids.size}/${need}`;
}

/** Keeps the panel message fresh until playback ends or the message disappears. */
const panels = new Map<GuildPlayer, { timer: NodeJS.Timeout; msg: Message }>();

function track(msg: Message, p: GuildPlayer): void {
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
async function startPanel(i: ChatInputCommandInteraction, p: GuildPlayer): Promise<void> {
  await new Promise((r) => setTimeout(r, 800));
  const ui = nowPlaying(p);
  if (ui) track(await i.followUp(ui), p);
}

/** Voice joins in progress, so two simultaneous /play calls share one player. */
const joining = new Map<string, Promise<GuildPlayer>>();

async function ensurePlayer(i: ChatInputCommandInteraction): Promise<GuildPlayer> {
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

async function handleCommand(i: ChatInputCommandInteraction): Promise<void> {
  const gid = i.guildId!;
  const cmd = i.commandName;
  const only = settings[gid]?.channelId;
  if (only && i.channelId !== only && cmd !== 'settings' && cmd !== 'dj') throw new Error(`Use music commands in <#${only}>`);
  if (cmd !== 'play' && cmd !== 'search' && cmd !== 'playlist' && cmd !== 'dj' && cmd !== 'settings' && cmd !== 'stats' && cmd !== 'radio' && !READ_ONLY.has(cmd)) {
    const p = needPlayer(gid);
    sameChannel(i.member as GuildMember, p);
    if (DJ_ONLY.has(cmd)) checkDj(i.member as GuildMember, p);
  }
  switch (i.commandName) {
    case 'play': {
      await i.deferReply();
      const q = i.options.getString('query', true);
      const target = isUrl(q)
        ? q
        : `${i.options.getString('source') === 'yt' ? 'ytsearch1' : 'scsearch1'}:${q}`;
      if (isUrl(q)) assertPublicUrl(q);
      if (isSpotifyUrl(q) || isLinkUrl(q)) {
        const label = isSpotifyUrl(q) ? 'Spotify' : linkLabel(q);
        const sp = isSpotifyUrl(q) ? await readSpotify(q) : await readLink(q);
        const metas = sp.items.map((it) => toMeta(it, sp.thumbnail, i.user.username));
        const p = await ensurePlayer(i);
        const pos = p.add(...metas);
        const total = metas.reduce((a, t) => a + (t.duration ?? 0), 0);
        const e = addedEmbed(
          sp.kind === 'track' ? `➕ Added to queue (${label} → SoundCloud)` : `➕ ${label} ${sp.kind} added`,
          sp.name, q,
          sp.kind === 'track'
            ? (pos === 0 ? 'Now playing' : `Position **#${pos}**`)
            : `**${metas.length}** tracks • \`${fmt(total)}\`\nMatched on SoundCloud as each track starts.`,
          sp.thumbnail, label === 'Spotify' ? 0x1db954 : 0x57f287,
        );
        await i.editReply({ embeds: [e] });
        if (pos === 0) await startPanel(i, p);
        return;
      }
      if (isPlaylistUrl(q)) {
        const pl = await resolvePlaylist(q, i.user.username);
        const p = await ensurePlayer(i);
        const pos = p.add(...pl.tracks);
        const total = pl.tracks.reduce((a, t) => a + (t.duration ?? 0), 0);
        const e = addedEmbed(
          '➕ Playlist added', pl.title, q,
          `**${pl.tracks.length}** tracks • \`${fmt(total)}\`` +
            (pl.tracks.length >= MAX_PLAYLIST ? `\nOnly the first ${MAX_PLAYLIST} were added.` : ''),
          pl.tracks[0].thumbnail,
        );
        await i.editReply({ embeds: [e] });
        if (pos === 0) await startPanel(i, p);
        return;
      }
      const meta = await resolve(target, i.user.username);
      const p = await ensurePlayer(i);
      const pos = p.add(meta);
      if (pos === 0) {
        await new Promise((r) => setTimeout(r, 800));
        const msg = await i.editReply(nowPlaying(p)!);
        track(msg, p);
      } else {
        const e = addedEmbed('➕ Added to queue', meta.title, meta.url,
          `Position **#${pos}**${meta.duration ? ` • \`${fmt(meta.duration)}\`` : ''}`, meta.thumbnail);
        await i.editReply({ embeds: [e] });
      }
      return;
    }
    case 'search': {
      await i.deferReply();
      const q = i.options.getString('query', true);
      const hits = await search(q, i.options.getString('source') === 'yt' ? 'yt' : 'sc', i.user.username);
      if (!hits.length) throw new Error('No results');

      const menu = new StringSelectMenuBuilder()
        .setCustomId(`search_${i.id}`)
        .setPlaceholder('Pick one or more tracks')
        .setMaxValues(hits.length)
        .addOptions(
          hits.map((h, n) => ({
            label: h.title.slice(0, 100),
            description: `${h.uploader}${h.duration ? ` • ${fmt(h.duration)}` : ''}`.slice(0, 100),
            value: String(n),
          })),
        );
      const list = hits
        .map((h, n) => `\`${n + 1}.\` [${h.title}](${h.url}) — ${h.uploader}${h.duration ? ` \`${fmt(h.duration)}\`` : ''}`)
        .join('\n');
      const msg = await i.editReply({
        embeds: [new EmbedBuilder().setTitle(`Results for "${q}"`).setDescription(list).setColor(0x5865f2)],
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
      });

      let picked: StringSelectMenuInteraction;
      try {
        picked = await msg.awaitMessageComponent({
          componentType: ComponentType.StringSelect,
          filter: (m) => m.user.id === i.user.id && m.customId === menu.data.custom_id,
          time: 30_000,
        });
      } catch {
        await i.editReply({ content: 'Search timed out.', embeds: [], components: [] });
        return;
      }
      const chosen = picked.values.map((v) => hits[Number(v)]);
      const hit = chosen[0];
      await picked.deferUpdate();
      const p = await ensurePlayer(i);
      const pos = p.add(...chosen);
      const e = addedEmbed(pos === 0 ? '▶ Starting' : '➕ Added to queue', hit.title, hit.url,
        chosen.length > 1 ? `${chosen.length} tracks added` : pos === 0 ? 'Now playing' : `Position **#${pos}**${hit.duration ? ` • \`${fmt(hit.duration)}\`` : ''}`, hit.thumbnail);
      await i.editReply({ embeds: [e], components: [] });
      if (pos === 0) await startPanel(i, p);
      return;
    }
    case 'nowplaying': {
      const ui = nowPlaying(needPlayer(gid));
      if (!ui) throw new Error('Nothing is playing');
      const msg = await (await i.reply({ ...ui, withResponse: true })).resource!.message!;
      track(msg, players.get(gid)!);
      return;
    }
    case 'queue': {
      const p = needPlayer(gid);
      if (!p.queue.length) throw new Error('Queue is empty');
      await i.reply(queueView(p, 0));
      return;
    }
    case 'seek': {
      const p = needPlayer(gid);
      const sec = parseTime(i.options.getString('time', true));
      const total = p.current?.duration;
      if (total && sec >= total) throw new Error(`That track is only ${fmt(total)} long`);
      p.seek(sec);
      await i.reply(`⏩ Jumped to \`${fmt(sec)}\``);
      return;
    }
    case 'replay':
      needPlayer(gid).seek(0);
      await i.reply('🔄 Restarted');
      return;
    case 'previous': {
      const prev = needPlayer(gid).previous();
      await i.reply(`⏮ Back to **${prev.title}**`);
      return;
    }
    case 'playlist': {
      const uid = i.user.id;
      const sub = i.options.getSubcommand();
      const mine = (playlists[uid] ??= {});
      if (sub === 'list') {
        const names = Object.entries(mine);
        if (!names.length) throw new Error('You have no playlists. Use /playlist save');
        const text = names.map(([n, t]) => `**${n}** — ${t.length} tracks`).join('\n');
        await i.reply({ embeds: [new EmbedBuilder().setTitle('Your playlists').setDescription(text).setColor(0x5865f2)], ephemeral: true });
        return;
      }
      const name = i.options.getString('name', true).trim();
      if (name in Object.prototype) throw new Error('Choose a different playlist name');
      if (sub === 'save') {
        const p = needPlayer(gid);
        sameChannel(i.member as GuildMember, p);
        if (!p.queue.length) throw new Error('The queue is empty');
        if (!mine[name] && Object.keys(mine).length >= 25) throw new Error('You can keep up to 25 playlists');
        mine[name] = p.queue.map(({ title, url, duration, thumbnail }) => ({ title, url, duration, thumbnail, by: i.user.username }));
        saveJson('playlists.json', playlists);
        await i.reply(`💾 Saved **${name}** (${p.queue.length} tracks)`);
        return;
      }
      const list = mine[name];
      if (!list) throw new Error(`No playlist named "${name}"`);
      if (sub === 'delete') {
        delete mine[name];
        saveJson('playlists.json', playlists);
        await i.reply(`🗑 Deleted **${name}**`);
        return;
      }
      await i.deferReply();
      const p = await ensurePlayer(i);
      const pos = p.add(...list.map((t) => ({ ...t, by: i.user.username })));
      await i.editReply(`➕ Queued **${name}** (${list.length} tracks)`);
      if (pos === 0) await startPanel(i, p);
      return;
    }
    case 'dj': {
      const sub = i.options.getSubcommand();
      const cfg = (settings[gid] ??= {});
      if (sub === 'set') {
        const role = i.options.getRole('role', true);
        cfg.djRole = role.id;
        saveJson('settings.json', settings);
        await i.reply(`🎧 DJ role set to <@&${role.id}>. Others can still play, pause and loop.`);
      } else if (sub === 'clear') {
        delete cfg.djRole;
        saveJson('settings.json', settings);
        await i.reply('DJ role removed');
      } else {
        await i.reply(cfg.djRole ? `🎧 DJ role: <@&${cfg.djRole}>` : 'No DJ role set');
      }
      return;
    }
    case 'settings': {
      const sub = i.options.getSubcommand();
      const cfg = (settings[gid] ??= {});
      if (sub === 'set') {
        cfg.maxQueue = i.options.getInteger('max_queue') ?? cfg.maxQueue;
        cfg.perUser = i.options.getInteger('per_user') ?? cfg.perUser;
        cfg.channelId = i.options.getChannel('channel')?.id ?? cfg.channelId;
      } else if (sub === 'reset') {
        delete cfg.maxQueue; delete cfg.perUser; delete cfg.channelId;
      }
      saveJson('settings.json', settings);
      await i.reply(`⚙️ Max queue: ${cfg.maxQueue ?? MAX_QUEUE} • Per person: ${cfg.perUser || 'no limit'} • Channel: ${cfg.channelId ? `<#${cfg.channelId}>` : 'any'}`);
      return;
    }
    case 'stats': {
      const top = Object.values(stats.guilds[gid] ?? {}).sort((a, b) => b.n - a.n).slice(0, 5)
        .map((t, n) => `\`${n + 1}.\` ${t.title} (${t.n}×)`).join('\n') || '*Nothing played yet*';
      const up = Math.floor(process.uptime());
      await i.reply({ embeds: [new EmbedBuilder().setTitle('Stats').setColor(0x5865f2).addFields(
        { name: 'Uptime', value: fmt(up), inline: true },
        { name: 'Servers', value: String(client.guilds.cache.size), inline: true },
        { name: 'Playing now', value: String(players.size), inline: true },
        { name: 'Tracks played', value: String(stats.played), inline: true },
        { name: 'Ping', value: `${client.ws.ping} ms`, inline: true },
        { name: 'Top tracks here', value: top },
      )] });
      return;
    }
    case 'radio': {
      await i.deferReply();
      const q = i.options.getString('query', true);
      const hits = await search(q, 'sc', i.user.username, 5);
      if (!hits.length) throw new Error('No results');
      const p = await ensurePlayer(i);
      const pos = p.add(...hits);
      p.autoplay = true;
      await i.editReply({ embeds: [addedEmbed('📻 Radio', q, null, `Started with ${hits.length} tracks, then related songs keep playing (autoplay on). Use /stop to end.`, hits[0].thumbnail)] });
      if (pos === 0) await startPanel(i, p);
      return;
    }
    case 'lyrics': {
      await i.deferReply();
      const typed = i.options.getString('song');
      const query = typed ?? (players.get(gid)?.current ? cleanTitle(players.get(gid)!.current!.title) : null);
      if (!query) throw new Error('Nothing is playing. Use /lyrics song:<name>');
      const found = await lyrics(query);
      if (!found) throw new Error(`No lyrics found for "${query}"`);
      const text = found.text.length > 4000 ? `${found.text.slice(0, 4000)}…` : found.text;
      await i.editReply({
        embeds: [new EmbedBuilder().setTitle(`${found.title} — ${found.artist}`).setDescription(text).setColor(0x5865f2).setFooter({ text: 'Lyrics from lrclib.net' })],
      });
      return;
    }
    case 'autoplay': {
      const p = needPlayer(gid);
      p.autoplay = !p.autoplay;
      await i.reply(p.autoplay ? '🎲 Autoplay on' : 'Autoplay off');
      return;
    }
    case 'filter': {
      const name = i.options.getString('effect', true) as FilterName;
      needPlayer(gid).setFilter(name);
      await i.reply(name === 'off' ? '🎚 Effects off' : `🎚 ${FILTERS[name].label} on`);
      return;
    }
    case 'skip':
      needPlayer(gid).skip();
      await i.reply('⏭ Skipped');
      return;
    case 'pause': {
      const p = needPlayer(gid);
      if (!p.paused) p.togglePause();
      await i.reply('⏸ Paused');
      return;
    }
    case 'resume': {
      const p = needPlayer(gid);
      if (p.paused) p.togglePause();
      await i.reply('▶ Resumed');
      return;
    }
    case 'volume': {
      const pct = i.options.getInteger('percent', true);
      needPlayer(gid).setVolume(pct / 100);
      await i.reply(`🔊 Volume ${pct}%`);
      return;
    }
    case 'loop': {
      const p = needPlayer(gid);
      p.loop = !p.loop;
      await i.reply(p.loop ? '🔁 Loop on' : 'Loop off');
      return;
    }
    case 'shuffle':
      needPlayer(gid).shuffle();
      await i.reply('🔀 Shuffled');
      return;
    case 'remove': {
      const n = i.options.getInteger('number', true);
      const removed = needPlayer(gid).remove(n);
      await i.reply(removed ? `🗑 Removed **${removed.title}**` : 'No track with that number');
      return;
    }
    case 'move': {
      const m = needPlayer(gid).move(i.options.getInteger('from', true), i.options.getInteger('to', true));
      await i.reply(m ? `↕ Moved **${m.title}**` : 'Use numbers from /queue');
      return;
    }
    case 'skipto': {
      const m = needPlayer(gid).skipTo(i.options.getInteger('number', true));
      await i.reply(m ? `⏭ Skipping to **${m.title}**` : 'No track with that number');
      return;
    }
    case 'history': {
      const p = needPlayer(gid);
      await i.reply(historyView(p));
      return;
    }
    case 'voteskip':
      await i.reply(voteSkip(i.member as GuildMember, needPlayer(gid)));
      return;
    case 'clear':
      await i.reply(`🧹 Cleared ${needPlayer(gid).clear()} tracks`);
      return;
    case 'stop':
      needPlayer(gid).destroy();
      await i.reply('⏹ Stopped');
      return;
  }
}

async function handleButton(i: ButtonInteraction): Promise<void> {
  const p = i.guildId ? players.get(i.guildId) : undefined;
  if (!p) {
    await i.deferUpdate();
    return;
  }
  if ((i.member as GuildMember).voice.channelId !== p.channelId) {
    await i.reply({ content: '⚠️ Join the bot\'s voice channel to use these buttons', ephemeral: true });
    return;
  }
  if (DJ_BUTTONS.has(i.customId)) {
    try {
      checkDj(i.member as GuildMember, p);
    } catch (e) {
      await i.reply({ content: `⚠️ ${(e as Error).message}`, ephemeral: true });
      return;
    }
  }
  switch (i.customId) {
    case 'np_pause': p.togglePause(); break;
    case 'np_skip': p.skip(); break;
    case 'np_prev':
      try { p.previous(); } catch (e) {
        await i.reply({ content: `⚠️ ${(e as Error).message}`, ephemeral: true });
        return;
      }
      break;
    case 'np_loop': p.loop = !p.loop; break;
    case 'np_vote': {
      const msg = voteSkip(i.member as GuildMember, p);
      await i.reply({ content: msg, ephemeral: true });
      return;
    }
    case 'np_like': {
      const cur = p.current;
      const mine = (playlists[i.user.id] ??= {});
      const list = (mine['Favorites'] ??= []);
      let msg = '❤ Already in your Favorites';
      if (cur && !list.some((t) => t.url === cur.url)) {
        if (list.length >= 100) msg = '⚠️ Favorites is full (100 tracks)';
        else {
          const { title, url, duration, thumbnail } = cur;
          list.push({ title, url, duration, thumbnail, by: i.user.username });
          saveJson('playlists.json', playlists);
          msg = '❤ Saved to Favorites. Play it with `/playlist play Favorites`';
        }
      }
      await i.reply({ content: msg, ephemeral: true });
      return;
    }
    case 'np_shuffle': p.shuffle(); break;
    case 'np_voldown': p.setVolume(Math.max(0, Math.round(p.volume * 10 - 1) / 10)); break;
    case 'np_volup': p.setVolume(Math.min(2, Math.round(p.volume * 10 + 1) / 10)); break;
    case 'np_stop': p.destroy(); break;
  }
  // Skip needs a moment before the next track is current.
  if (i.customId === 'np_skip' || i.customId === 'np_prev') await new Promise((r) => setTimeout(r, 800));
  const ui = nowPlaying(p);
  if (ui) await i.update(ui);
  else await i.update({ embeds: [new EmbedBuilder().setDescription('⏹ Playback finished').setColor(0x747f8d)], components: [] });
}

/** Queue paging buttons and the remove menu, plus the panel's filter menu. */
async function handleQueueComponent(i: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  const p = i.guildId ? players.get(i.guildId) : undefined;
  if (!p?.queue.length) {
    await i.deferUpdate();
    return;
  }
  const member = i.member as GuildMember;
  if (i.isButton()) {
    await i.update(queueView(p, Number(i.customId.slice(3))));
    return;
  }
  if (member.voice.channelId !== p.channelId) {
    await i.reply({ content: '⚠️ Join the bot\'s voice channel to use this', ephemeral: true });
    return;
  }
  if (i.customId === 'hq') {
    const recent = p.history.slice(-10).reverse();
    p.add(...i.values.map((v) => ({ ...recent[Number(v)], by: i.user.username })));
    await i.update({ content: `➕ Queued ${i.values.length} track(s)`, embeds: [], components: [] });
    return;
  }
  try {
    checkDj(member, p);
  } catch (e) {
    await i.reply({ content: `⚠️ ${(e as Error).message}`, ephemeral: true });
    return;
  }
  if (i.customId === 'np_filter') {
    p.setFilter(i.values[0] as FilterName);
    await new Promise((r) => setTimeout(r, 800));
    const ui = nowPlaying(p);
    if (ui) await i.update(ui);
    else await i.deferUpdate();
    return;
  }
  // Highest index first so earlier removals don't shift the rest.
  for (const n of i.values.map(Number).sort((a, b) => b - a)) p.remove(n);
  await i.update(queueView(p, Number(i.customId.slice(3))));
}

client.on('interactionCreate', async (i) => {
  if (i.isAutocomplete() && i.commandName === 'playlist') {
    const typed = i.options.getFocused().toLowerCase();
    const names = Object.keys(playlists[i.user.id] ?? {}).filter((n) => n.toLowerCase().includes(typed));
    await i.respond(names.slice(0, 25).map((n) => ({ name: n, value: n }))).catch(() => {});
    return;
  }
  if (i.isAutocomplete()) {
    const q = i.options.getFocused().trim();
    if (q.length < 2 || isUrl(q)) return void i.respond([]).catch(() => {});
    const list = await suggestions(q);
    await i.respond(list.slice(0, 8).map((s) => ({ name: s.slice(0, 100), value: s.slice(0, 100) }))).catch(() => {});
    return;
  }
  try {
    if (i.isChatInputCommand() && i.inGuild()) await handleCommand(i);
    else if (i.isButton() && i.customId.startsWith('qp_')) await handleQueueComponent(i);
    else if (i.isButton()) await handleButton(i);
    else if (i.isStringSelectMenu() && /^(qr_|np_filter|hq)/.test(i.customId)) await handleQueueComponent(i);
  } catch (e) {
    const content = `⚠️ ${(e as Error).message}`;
    if (!i.isRepliable()) return;
    if (i.deferred || i.replied) await i.editReply({ content, embeds: [], components: [] }).catch(() => {});
    else await i.reply({ content, ephemeral: true }).catch(() => {});
  }
});

client.on('voiceStateUpdate', (oldState, newState) => {
  const gid = (newState.guild ?? oldState.guild).id;
  const p = players.get(gid);
  if (!p) return;
  if (newState.id === client.user?.id && newState.channelId) p.channelId = newState.channelId;
  const channel = newState.guild.channels.cache.get(p.channelId);
  if (!channel?.isVoiceBased()) return;
  p.setAlone(channel.members.filter((m) => !m.user.bot).size === 0);
});

client.once('clientReady', async (c) => {
  const rest = new REST().setToken(token);
  // Guild commands update instantly; global ones can take up to an hour.
  const route = guildId
    ? Routes.applicationGuildCommands(c.user.id, guildId)
    : Routes.applicationCommands(c.user.id);
  await rest.put(route, { body: commands });
  console.log(`Logged in as ${c.user.tag}, ${commands.length} commands registered`);
  startHealthServer(() => client.isReady());
  scheduleYtDlpUpdates();
  await restoreSessions();
  setInterval(() => {
    saveSessions();
    saveJson('stats.json', stats);
  }, 10_000);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    saveSessions();
    saveJson('stats.json', stats);
    process.exit(0);
  });
}

process.on('unhandledRejection', (e) => console.error('unhandled:', e));
client.login(token);
