# musicbot

A self-hosted Discord music bot written in TypeScript with discord.js and @discordjs/voice. Audio is streamed with yt-dlp and ffmpeg, so it plays YouTube, SoundCloud and anything else yt-dlp supports. Spotify links work too, with no API key.

## Features

- **Sources:** YouTube and SoundCloud search, direct links, and YouTube playlists (up to a capped number of tracks).
- **Spotify:** track, album and playlist links are read from Spotify's public embed page and each track is matched on YouTube when it starts playing. Private lists don't work.
- **Live now-playing panel:** progress bar, up-next, and buttons (previous, pause, skip, loop, stop, shuffle, volume, vote skip, like) plus a filter menu, refreshed every few seconds. A new panel replaces the old one.
- **Queue tools:** paged queue with a remove menu, move, skip to, history, vote skip, loop, shuffle, seek, replay, previous, remove, and autoplay of related YouTube tracks when the queue ends.
- **Filters:** bass boost, nightcore, vaporwave, 8D audio, treble boost, karaoke, reverb and 1.25x speed.
- **Saved playlists:** save the current queue per user and play it again later. The ❤ button adds tracks to a "Favorites" playlist.
- **DJ role:** limit skip, stop, volume and other controls to a role.
- **More links:** Deezer (track, album, playlist) and Apple Music (album, playlist) links are read from their public pages and matched on YouTube as each track starts.
- **Server settings:** cap the queue, limit tracks per person, and restrict commands to one channel.
- **Radio and stats:** `/radio` starts an endless station; `/stats` shows uptime and top tracks.
- **Lyrics** for the current track or a search.
- **Safe by default:** links are checked against private hosts (including names that resolve to private IPs), and `/play`, `/search` and `/radio` have a 3 second per-user cooldown.
- **Resilient:** the next track is prefetched, queues are restored after a restart, the bot leaves when idle or alone, and yt-dlp updates itself on startup and daily.

## Commands

| Command | Description |
| --- | --- |
| `/play <query> [source]` | Play a URL or search (YouTube by default, or SoundCloud) |
| `/search <query> [source]` | Pick one or more of the top 5 results |
| `/nowplaying`, `/queue` | Show the live player panel or the paged queue (with a remove menu) |
| `/skip`, `/pause`, `/resume`, `/stop` | Playback control (`/stop` clears the queue and leaves) |
| `/seek <time>`, `/replay`, `/previous` | Jump to `1:30`, restart the track, or go back |
| `/volume <0-200>` | Set the volume |
| `/loop`, `/shuffle`, `/autoplay` | Loop the queue, shuffle upcoming tracks, keep playing related songs |
| `/remove <number>`, `/clear` | Edit the queue |
| `/move <from> <to>`, `/skipto <number>` | Reorder the queue or jump ahead |
| `/history` | Recently played tracks, with a menu to queue them again |
| `/voteskip` | Skip when most listeners in the voice channel agree |
| `/filter <effect>` | Apply an audio effect (or turn it off) |
| `/playlist save\|play\|list\|delete` | Manage your saved playlists |
| `/dj set\|clear\|show` | Restrict controls to a role (needs Manage Server) |
| `/lyrics [song]` | Show lyrics |
| `/radio <query>` | Start an endless station from a song, artist or genre |
| `/stats` | Uptime, servers, tracks played and this server's top tracks |
| `/settings set\|reset\|show` | Max queue, per-person limit and command channel (needs Manage Server) |

Controls only work for people in the bot's voice channel. On shutdown (SIGTERM or SIGINT) the bot saves queues, stops its yt-dlp and ffmpeg processes and leaves voice.

## Quick start

Requires Node.js 22 or newer, ffmpeg and yt-dlp.

1. Create an app and bot in the [Discord Developer Portal](https://discord.com/developers/applications). No privileged intents are needed. Invite it with the `bot` and `applications.commands` scopes and the Connect and Speak permissions.
2. Install the tools: `brew install yt-dlp ffmpeg` on macOS, or your package manager.
3. `npm install`
4. Copy `.env.example` to `.env` and set `DISCORD_TOKEN`.
5. `npm run dev`

Slash commands register on startup.

### Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token |
| `GUILD_ID` | no | Register commands in one server for instant updates. Unset registers globally, which can take a while |
| `DATA_DIR` | no | Folder for saved state and `cookies.txt` (default `data`) |
| `HEALTH_PORT` | no | Health check port, bound to localhost (default `3000`). `/` is the health check, `/metrics` returns uptime, lookup failures, playback failures and tracks played as JSON |

State saved in `DATA_DIR`: `sessions.json` (queues to restore), `playlists.json`, `settings.json` (DJ roles and limits), `stats.json` and the optional `cookies.txt`.

### Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run with file watching, loading `.env` |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled bot |
| `npm test` | Run the tests |

## Deploy with Docker

```bash
cp .env.example .env   # fill in DISCORD_TOKEN
docker compose up -d --build
```

The image bundles ffmpeg and yt-dlp, runs as a non-root user and has a health check against `127.0.0.1:$HEALTH_PORT` that reports healthy only while connected to Discord. State lives in the `botdata` volume at `/data`. yt-dlp updates itself while running; a `docker compose build --no-cache` also pulls the newest release.

### Automatic deploys

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs on pushes to `main`. It type-checks and tests (the same checks run on every pull request in [`ci.yml`](.github/workflows/ci.yml)), then copies the repo over SSH to `~/musicbot` on your server and runs `docker compose up -d --build`. `.env` and `data/` stay on the server. It needs these repository secrets: `VM_SSH_KEY`, `VM_HOST_KEY` (a trusted `ssh-keyscan` line), `VM_HOST` and `VM_USER`.

## Project layout

| File | Role |
| --- | --- |
| `src/index.ts` | Entry point: routes interactions, voice events, startup and shutdown |
| `src/state.ts` | Client, player map, saved data, DJ checks, panels |
| `src/handle-command.ts`, `src/handle-component.ts` | Slash command handlers; button and menu handlers |
| `src/commands.ts` | Slash command definitions |
| `src/player.ts` | Per-server queue, voice connection, prefetch, restore |
| `src/audio.ts` | yt-dlp and ffmpeg: lookups, streams, filters, autoplay |
| `src/spotify.ts` | Spotify link reader |
| `src/ui.ts` | Embeds and formatting |
| `src/store.ts` | Atomic JSON persistence |
| `src/health.ts`, `src/update.ts` | Health and metrics endpoint, yt-dlp updater |

## YouTube cookies (needed on servers whose IP YouTube blocks, e.g. Oracle)

YouTube answers "Sign in to confirm you're not a bot" to datacenter IPs. Logging in with cookies fixes it.

1. Make a **throwaway** Google account (not your main one; Google can ban accounts used for this).
2. In a private/incognito window, sign in to youtube.com with it. Open `https://www.youtube.com/robots.txt` in the same tab.
3. Export that tab's cookies with the "Get cookies.txt LOCALLY" extension (Netscape format), then close the private window so the session is not rotated.
4. Put the file on the server, then restart the bot:
   ```bash
   scp -i <deploy-key> cookies.txt ubuntu@<vm-ip>:~/cookies.txt
   ssh -i <deploy-key> ubuntu@<vm-ip> 'cd ~/musicbot && docker compose cp ~/cookies.txt bot:/data/cookies.txt && rm ~/cookies.txt && docker compose restart bot'
   ```
The bot uses `data/cookies.txt` for YouTube only. When it expires (weeks to months), repeat the steps.
