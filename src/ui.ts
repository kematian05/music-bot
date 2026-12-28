import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { FILTERS } from './audio.js';
import type { GuildPlayer } from './player.js';

export const fmt = (s: number): string => {
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

/** The "now playing" embed and its buttons, or null when nothing is playing. */
export function nowPlaying(p: GuildPlayer) {
  const m = p.current;
  if (!m) return null;
  const pos = p.position;
  let bar: string;
  if (m.duration) {
    const at = Math.min(20, Math.floor((Math.min(pos, m.duration) / m.duration) * 20));
    bar = `\`${fmt(pos)}\` ${'▬'.repeat(at)}🔘${'▬'.repeat(20 - at)} \`${fmt(m.duration)}\``;
  } else {
    bar = `\`${fmt(pos)}\` 🔴 live / unknown length`;
  }
  const embed = new EmbedBuilder()
    .setAuthor({ name: p.paused ? '⏸ Paused' : '▶ Now playing' })
    .setTitle(m.title)
    .setDescription(bar)
    .setColor(p.paused ? 0xf0b232 : 0x5865f2)
    .setFooter({ text: `Requested by ${m.by} • Volume ${Math.round(p.volume * 100)}% • ${p.queue.length - 1} up next${p.filter !== 'off' ? ` • ${FILTERS[p.filter].label}` : ''}${p.autoplay ? ' • Autoplay' : ''}` });
  if (m.url.startsWith('http')) embed.setURL(m.url);
  if (m.thumbnail) embed.setThumbnail(m.thumbnail);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('np_prev').setLabel('⏮').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_pause').setLabel(p.paused ? '▶ Resume' : '⏸ Pause').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('np_skip').setLabel('⏭ Skip').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('np_loop')
      .setLabel(p.loop ? '🔁 Loop: on' : '🔁 Loop: off')
      .setStyle(p.loop ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_stop').setLabel('⏹ Stop').setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row] };
}

export function queueEmbed(p: GuildPlayer) {
  let total = 0;
  let lines = '';
  p.queue.forEach((m, i) => {
    total += m.duration ?? 0;
    if (i > 10) return;
    const dur = m.duration ? fmt(m.duration) : '?';
    lines += i === 0 ? `▶ **${m.title}** \`${dur}\`\n\n` : `\`${i}.\` ${m.title} \`${dur}\`\n`;
  });
  if (p.queue.length > 11) lines += `…and ${p.queue.length - 11} more\n`;
  return new EmbedBuilder()
    .setTitle('Queue')
    .setDescription(lines)
    .setColor(0x5865f2)
    .setFooter({ text: `${p.queue.length} tracks • ${fmt(total)} total` });
}

/** Accepts 90, 1:30 or 1:02:03 and returns seconds. */
export function parseTime(input: string): number {
  const raw = input.trim().split(':');
  const parts = raw.map(Number);
  // Every part must be a plain number; minutes and seconds after the first part stay under 60.
  if (raw.length > 3 || raw.some((x) => !/^\d+$/.test(x)) || parts.slice(1).some((n) => n > 59)) {
    throw new Error('Use a time like 90, 1:30 or 1:02:03');
  }
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
