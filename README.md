# musicbot

TypeScript (discord.js + @discordjs/voice) Discord music bot. Audio comes from yt-dlp + ffmpeg (YouTube, SoundCloud, many others).

Local: `brew install yt-dlp ffmpeg`, `npm install`, fill `.env` (see `.env.example`), `npm run dev`.
Server: `docker compose up -d --build`.

Commands: `/play`, `/search`, `/nowplaying`, `/queue`, `/seek`, `/replay`, `/previous`, `/playlist`, `/skip`, `/pause`, `/resume`, `/volume`, `/loop`, `/shuffle`, `/remove`, `/clear`, `/stop`.

Keep yt-dlp updated (`brew upgrade yt-dlp`); rebuild the image with `--no-cache` to update it on the server.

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
