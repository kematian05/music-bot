# musicbot

TypeScript (discord.js + @discordjs/voice) Discord music bot. Audio comes from yt-dlp + ffmpeg (YouTube, SoundCloud, many others).

Local: `brew install yt-dlp ffmpeg`, `npm install`, fill `.env` (see `.env.example`), `npm run dev`.
Server: `docker compose up -d --build`.

Commands: `/play`, `/search`, `/nowplaying`, `/queue`, `/seek`, `/replay`, `/previous`, `/playlist`, `/skip`, `/pause`, `/resume`, `/volume`, `/loop`, `/shuffle`, `/remove`, `/clear`, `/stop`.

Keep yt-dlp updated (`brew upgrade yt-dlp`); rebuild the image with `--no-cache` to update it on the server.
