import { ActionRowBuilder, ComponentType, StringSelectMenuBuilder, StringSelectMenuInteraction, ChatInputCommandInteraction, EmbedBuilder, GuildMember } from 'discord.js';
import { FILTERS, assertPublicResolved, FilterName, MAX_PLAYLIST, cleanTitle, lyrics, isPlaylistUrl, isUrl, resolve, resolvePlaylist, search } from './audio.js';
import { MAX_QUEUE } from './player.js';
import { saveJson } from './store.js';
import { isSpotifyUrl, readSpotify, toMeta } from './spotify.js';
import { type Stats } from './social.js';
import { isLinkUrl, linkLabel, readLink } from './links.js';
import { commands } from './commands.js';
import { fmt, nowPlaying, parseTime, historyView, queueView } from './ui.js';
import { guildId, client, players, addedEmbed, needPlayer, sameChannel, playlists, settings, DJ_ONLY, checkDj, stats, READ_ONLY, voteSkip, track, startPanel, ensurePlayer } from './state.js';
/** Per-user cooldown for commands that spawn yt-dlp. */
const COOLDOWN_MS = 3000;
const lastUsed = new Map<string, number>();

export async function handleCommand(i: ChatInputCommandInteraction): Promise<void> {
  const gid = i.guildId!;
  const cmd = i.commandName;
  if (cmd === 'play' || cmd === 'search' || cmd === 'radio') {
    const wait = (lastUsed.get(i.user.id) ?? 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) throw new Error(`Slow down, try again in ${Math.ceil(wait / 1000)}s`);
    lastUsed.set(i.user.id, Date.now());
  }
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
        : `${i.options.getString('source') === 'sc' ? 'scsearch1' : 'ytsearch1'}:${q}`;
      if (isUrl(q)) await assertPublicResolved(q);
      if (isSpotifyUrl(q) || isLinkUrl(q)) {
        const label = isSpotifyUrl(q) ? 'Spotify' : linkLabel(q);
        const sp = isSpotifyUrl(q) ? await readSpotify(q) : await readLink(q);
        const metas = sp.items.map((it) => toMeta(it, sp.thumbnail, i.user.username));
        const p = await ensurePlayer(i);
        const pos = p.add(...metas);
        const total = metas.reduce((a, t) => a + (t.duration ?? 0), 0);
        const e = addedEmbed(
          sp.kind === 'track' ? `➕ Added to queue (${label} → YouTube)` : `➕ ${label} ${sp.kind} added`,
          sp.name, q,
          sp.kind === 'track'
            ? (pos === 0 ? 'Now playing' : `Position **#${pos}**`)
            : `**${metas.length}** tracks • \`${fmt(total)}\`\nMatched on YouTube as each track starts.`,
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
      const hits = await search(q, i.options.getString('source') === 'sc' ? 'sc' : 'yt', i.user.username);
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
      const hits = await search(q, 'yt', i.user.username, 5);
      if (!hits.length) throw new Error('No results');
      const p = await ensurePlayer(i);
      checkDj(i.member as GuildMember, p);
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
