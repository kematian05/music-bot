import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from 'discord.js';
import { FILTERS } from './audio.js';
import type { Meta } from './audio.js';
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
  const next = p.queue[1];
  if (next) embed.addFields({ name: 'Up next', value: next.title.slice(0, 200) });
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
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('np_shuffle').setLabel('🔀 Shuffle').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_voldown').setLabel('🔉 -10%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_volup').setLabel('🔊 +10%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_vote').setLabel('🗳 Vote skip').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('np_like').setLabel('❤ Like').setStyle(ButtonStyle.Secondary),
  );
  const filters = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('np_filter')
      .setPlaceholder('Audio filter')
      .addOptions(Object.entries(FILTERS).map(([value, f]) => ({ label: f.label, value, default: value === p.filter }))),
  );
  return { embeds: [embed], components: [row, row2, filters] };
}

/** Menu value that survives the queue changing: position plus the end of the url, checked on click. */
export const pickValue = (n: number, m: Meta): string => `${n}:${m.url.slice(-80)}`;
export const pickMatches = (value: string, m: Meta | undefined): boolean => !!m && value.slice(value.indexOf(':') + 1) === m.url.slice(-80);

const PAGE = 10;

/** One page of upcoming tracks, with page buttons and a menu to remove tracks from the page. */
export function queueView(p: GuildPlayer, page: number) {
  const upcoming = p.queue.length - 1;
  const pages = Math.max(1, Math.ceil(upcoming / PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);
  const first = 1 + page * PAGE;
  const slice = p.queue.slice(first, first + PAGE);
  const total = p.queue.reduce((s, m) => s + (m.duration ?? 0), 0);
  const cur = p.queue[0];
  const lines = slice.map((m, n) => `\`${first + n}.\` ${m.title} \`${m.duration ? fmt(m.duration) : '?'}\``).join('\n');
  const embed = new EmbedBuilder()
    .setTitle('Queue')
    .setDescription(`▶ **${cur.title}**\n\n${lines || '*Nothing up next*'}`.slice(0, 4000))
    .setColor(0x5865f2)
    .setFooter({ text: `Page ${page + 1}/${pages} • ${p.queue.length} tracks • ${fmt(total)} total` });
  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (slice.length) {
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`qr_${page}`)
        .setPlaceholder('Remove tracks…')
        .setMaxValues(slice.length)
        .addOptions(slice.map((m, n) => ({ label: `${first + n}. ${m.title}`.slice(0, 100), value: pickValue(first + n, m) }))),
    ));
  }
  components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`qp_${page - 1}`).setLabel('◀').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
    new ButtonBuilder().setCustomId(`qp_${page + 1}`).setLabel('▶').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
  ));
  return { embeds: [embed], components };
}

/** Recently played tracks (newest first) with a menu to queue them again. */
export function historyView(p: GuildPlayer) {
  const recent = p.history.slice(-10).reverse();
  const embed = new EmbedBuilder()
    .setTitle('Recently played')
    .setDescription(recent.map((m, n) => `\`${n + 1}.\` ${m.title}`).join('\n') || '*Nothing played yet*')
    .setColor(0x5865f2);
  if (!recent.length) return { embeds: [embed], components: [] };
  const menu = new StringSelectMenuBuilder()
    .setCustomId('hq')
    .setPlaceholder('Queue again…')
    .setMaxValues(recent.length)
    .addOptions(recent.map((m, n) => ({ label: `${n + 1}. ${m.title}`.slice(0, 100), value: pickValue(n, m) })));
  return { embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] };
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
