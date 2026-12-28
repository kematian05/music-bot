import { ButtonInteraction, StringSelectMenuInteraction, EmbedBuilder, GuildMember } from 'discord.js';
import { FilterName } from './audio.js';
import { saveJson } from './store.js';
import { addFavorite } from './social.js';
import { nowPlaying, historyView, pickMatches, queueView } from './ui.js';
import { guildId, players, playlists, DJ_BUTTONS, checkDj, voteSkip, track } from './state.js';
export async function handleButton(i: ButtonInteraction): Promise<void> {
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
      const list = ((playlists[i.user.id] ??= {})['Favorites'] ??= []);
      const msg = addFavorite(list, p.current, i.user.username);
      if (msg.startsWith('❤ Saved')) saveJson('playlists.json', playlists);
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
export async function handleQueueComponent(i: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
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
    const picked = i.values.filter((v) => pickMatches(v, recent[parseInt(v)])).map((v) => ({ ...recent[parseInt(v)], by: i.user.username }));
    if (!picked.length) {
      await i.update(historyView(p));
      return;
    }
    p.add(...picked);
    await i.update({ content: `➕ Queued ${picked.length} track(s)`, embeds: [], components: [] });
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
  for (const v of i.values.sort((a, b) => parseInt(b) - parseInt(a))) if (pickMatches(v, p.queue[parseInt(v)])) p.remove(parseInt(v));
  await i.update(queueView(p, Number(i.customId.slice(3))));
}
