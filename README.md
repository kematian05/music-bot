# musicbot

Rust (poise + serenity + songbird) Discord bot using Lavalink for audio.

1. Create an app at discord.com/developers, add a Bot, copy the token.
   Invite: OAuth2 URL with scopes `bot applications.commands`, permissions Connect + Speak.
2. `cp .env.example .env` and fill it in.
3. `docker compose up -d --build` (works on Oracle ARM too).
4. In Discord: `/play`, `/skip`, `/pause`, `/volume`, `/queue`, `/stop`.

Local dev: `docker compose up -d lavalink`, then `cargo run`.
YouTube may need an OAuth/poToken setup on datacenter IPs; SoundCloud works without it.
