import { REST, Routes } from 'discord.js';
import { isUrl, suggestions } from './audio.js';
import { saveJson } from './store.js';
import { commands } from './commands.js';
import { startHealthServer } from './health.js';
import { scheduleYtDlpUpdates } from './update.js';
import { token, guildId, client, players, playlists, saveSessions, restoreSessions, stats } from './state.js';
import { handleCommand } from './handle-command.js';
import { handleButton, handleQueueComponent } from './handle-component.js';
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
    for (const p of players.values()) p.destroy(); // kills yt-dlp/ffmpeg children and leaves voice
    void client.destroy();
    process.exit(0);
  });
}

process.on('unhandledRejection', (e) => console.error('unhandled:', e));
client.login(token);
