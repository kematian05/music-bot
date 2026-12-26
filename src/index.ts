import 'dotenv/config';
import {
  ActionRowBuilder,
  ButtonInteraction,
  ComponentType,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  GuildMember,
  Message,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { MAX_PLAYLIST, isPlaylistUrl, resolve, resolvePlaylist, search, suggestions } from './audio.js';
import { GuildPlayer } from './player.js';
import { fmt, nowPlaying, queueEmbed } from './ui.js';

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
        .setDescription('Where to search (default YouTube)')
        .addChoices({ name: 'YouTube', value: 'yt' }, { name: 'SoundCloud', value: 'sc' }),
    ),
  new SlashCommandBuilder()
    .setName('search')
    .setDescription('Search and pick one of the top 5 results')
    .addStringOption((o) => o.setName('query').setDescription('What to search for').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('source')
        .setDescription('Where to search (default YouTube)')
        .addChoices({ name: 'YouTube', value: 'yt' }, { name: 'SoundCloud', value: 'sc' }),
    ),
  new SlashCommandBuilder().setName('nowplaying').setDescription('Show the current track with a live progress bar'),
  new SlashCommandBuilder().setName('queue').setDescription('Show the queue'),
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
  new SlashCommandBuilder().setName('clear').setDescription('Clear the upcoming tracks (keeps the current one)'),
  new SlashCommandBuilder().setName('stop').setDescription('Stop playback, clear the queue and leave'),
].map((c) => c.toJSON());

function needPlayer(guild: string): GuildPlayer {
  const p = players.get(guild);
  if (!p) throw new Error('Nothing is playing');
  return p;
}

/** Controls only work for people in the bot's voice channel. */
function sameChannel(member: GuildMember | null | undefined, p: GuildPlayer): void {
  if (member?.voice.channelId !== p.channelId) throw new Error('Join the bot\'s voice channel to do that');
}

const READ_ONLY = new Set(['nowplaying', 'queue']);

/** Keeps the panel message fresh until playback ends or the message disappears. */
function track(msg: Message, p: GuildPlayer): void {
  const timer = setInterval(async () => {
    const ui = nowPlaying(p);
    try {
      if (ui) await msg.edit(ui);
      else {
        await msg.edit({ embeds: [new EmbedBuilder().setDescription('⏹ Playback finished').setColor(0x747f8d)], components: [] });
        clearInterval(timer);
      }
    } catch {
      clearInterval(timer);
    }
  }, 5_000);
}

async function ensurePlayer(i: ChatInputCommandInteraction): Promise<GuildPlayer> {
  const existing = players.get(i.guildId!);
  if (existing) {
    sameChannel(i.member as GuildMember, existing);
    return existing;
  }
  const channel = (i.member as GuildMember).voice.channel;
  if (!channel) throw new Error('Join a voice channel first');
  const p = await GuildPlayer.create(channel, () => players.delete(i.guildId!));
  players.set(i.guildId!, p);
  return p;
}

async function handleCommand(i: ChatInputCommandInteraction): Promise<void> {
  const gid = i.guildId!;
  const cmd = i.commandName;
  if (cmd !== 'play' && cmd !== 'search' && !READ_ONLY.has(cmd)) sameChannel(i.member as GuildMember, needPlayer(gid));
  switch (i.commandName) {
    case 'play': {
      await i.deferReply();
      const q = i.options.getString('query', true);
      const target = q.startsWith('http')
        ? q
        : `${i.options.getString('source') === 'sc' ? 'scsearch1' : 'ytsearch1'}:${q}`;
      const p = await ensurePlayer(i);
      if (isPlaylistUrl(q)) {
        const pl = await resolvePlaylist(q, i.user.username);
        const pos = p.add(...pl.tracks);
        const total = pl.tracks.reduce((a, t) => a + (t.duration ?? 0), 0);
        const e = new EmbedBuilder()
          .setAuthor({ name: '➕ Playlist added' })
          .setTitle(pl.title)
          .setURL(q)
          .setDescription(
            `**${pl.tracks.length}** tracks • \`${fmt(total)}\`` +
              (pl.tracks.length >= MAX_PLAYLIST ? `\nOnly the first ${MAX_PLAYLIST} were added.` : ''),
          )
          .setColor(0x57f287);
        if (pl.tracks[0].thumbnail) e.setThumbnail(pl.tracks[0].thumbnail);
        await i.editReply({ embeds: [e] });
        if (pos === 0) {
          await new Promise((r) => setTimeout(r, 800));
          const ui = nowPlaying(p);
          if (ui) track(await i.followUp(ui), p);
        }
        return;
      }
      const meta = await resolve(target, i.user.username);
      const pos = p.add(meta);
      if (pos === 0) {
        await new Promise((r) => setTimeout(r, 800));
        const msg = await i.editReply(nowPlaying(p)!);
        track(msg, p);
      } else {
        const e = new EmbedBuilder()
          .setAuthor({ name: '➕ Added to queue' })
          .setTitle(meta.title)
          .setURL(meta.url)
          .setDescription(`Position **#${pos}**${meta.duration ? ` • \`${fmt(meta.duration)}\`` : ''}`)
          .setColor(0x57f287);
        if (meta.thumbnail) e.setThumbnail(meta.thumbnail);
        await i.editReply({ embeds: [e] });
      }
      return;
    }
    case 'search': {
      await i.deferReply();
      const q = i.options.getString('query', true);
      const hits = await search(q, i.options.getString('source') === 'sc' ? 'sc' : 'yt', i.user.username);
      if (!hits.length) throw new Error('No results');

      const menu = new StringSelectMenuBuilder()
        .setCustomId(`search_${i.id}`)
        .setPlaceholder('Pick a track')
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
      const hit = hits[Number(picked.values[0])];
      await picked.deferUpdate();
      const p = await ensurePlayer(i);
      const pos = p.add(hit);
      const e = new EmbedBuilder()
        .setAuthor({ name: pos === 0 ? '▶ Starting' : '➕ Added to queue' })
        .setTitle(hit.title)
        .setURL(hit.url)
        .setDescription(pos === 0 ? 'Now playing' : `Position **#${pos}**${hit.duration ? ` • \`${fmt(hit.duration)}\`` : ''}`)
        .setColor(0x57f287);
      if (hit.thumbnail) e.setThumbnail(hit.thumbnail);
      await i.editReply({ embeds: [e], components: [] });
      if (pos === 0) {
        await new Promise((r) => setTimeout(r, 800));
        const ui = nowPlaying(p);
        if (ui) track(await i.followUp(ui), p);
      }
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
      await i.reply({ embeds: [queueEmbed(p)] });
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
  switch (i.customId) {
    case 'np_pause': p.togglePause(); break;
    case 'np_skip': p.skip(); break;
    case 'np_loop': p.loop = !p.loop; break;
    case 'np_stop': p.destroy(); break;
  }
  // Skip needs a moment before the next track is current.
  if (i.customId === 'np_skip') await new Promise((r) => setTimeout(r, 800));
  const ui = nowPlaying(p);
  if (ui) await i.update(ui);
  else await i.update({ embeds: [new EmbedBuilder().setDescription('⏹ Playback finished').setColor(0x747f8d)], components: [] });
}

client.on('interactionCreate', async (i) => {
  if (i.isAutocomplete()) {
    const q = i.options.getFocused().trim();
    if (q.length < 2 || q.startsWith('http')) return void i.respond([]).catch(() => {});
    const list = await suggestions(q);
    await i.respond(list.slice(0, 8).map((s) => ({ name: s.slice(0, 100), value: s.slice(0, 100) }))).catch(() => {});
    return;
  }
  try {
    if (i.isChatInputCommand() && i.inGuild()) await handleCommand(i);
    else if (i.isButton()) await handleButton(i);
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
});

process.on('unhandledRejection', (e) => console.error('unhandled:', e));
client.login(token);
