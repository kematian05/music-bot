# musicbot

Rust (poise + serenity + songbird) Discord music bot. Audio comes from yt-dlp (YouTube, SoundCloud, many others).

Local: `brew install yt-dlp ffmpeg cmake opus`, fill `.env`, `cargo run`.
Server: `docker compose up -d --build`.
Commands: `/play`, `/skip`, `/pause`, `/queue`, `/stop`.
Keep yt-dlp updated (`brew upgrade yt-dlp`); rebuild the image to update it on the server.
