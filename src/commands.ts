import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { FILTERS } from './audio.js';
import { MAX_QUEUE } from './player.js';

export const commands = [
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
