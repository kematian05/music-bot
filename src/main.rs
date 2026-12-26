use std::sync::Arc;

use lavalink_rs::{model::events, prelude::*};
use poise::serenity_prelude as serenity;
use songbird::SerenityInit;

struct Data {
    lavalink: LavalinkClient,
    songbird: Arc<songbird::Songbird>,
}

type Error = Box<dyn std::error::Error + Send + Sync>;
type Context<'a> = poise::Context<'a, Data, Error>;

/// Join the caller's voice channel and create a Lavalink player.
async fn join(ctx: Context<'_>) -> Result<PlayerContext, Error> {
    let guild_id = ctx.guild_id().ok_or("Use this in a server")?;
    let data = ctx.data();

    if let Some(p) = data.lavalink.get_player_context(guild_id) {
        return Ok(p);
    }

    let channel_id = {
        let guild = ctx.guild().ok_or("Guild not cached")?;
        guild
            .voice_states
            .get(&ctx.author().id)
            .and_then(|vs| vs.channel_id)
            .ok_or("Join a voice channel first")?
    };

    let (info, _) = data.songbird.join_gateway(guild_id, channel_id).await?;
    let player = data
        .lavalink
        .create_player_context(guild_id, info)
        .await?;
    Ok(player)
}

fn fmt_ms(ms: u64) -> String {
    let s = ms / 1000;
    format!("{}:{:02}", s / 60, s % 60)
}

/// Play a song, link or playlist (YouTube, Spotify, SoundCloud, ...).
#[poise::command(slash_command, guild_only)]
async fn play(ctx: Context<'_>, #[description = "Search or URL"] query: String) -> Result<(), Error> {
    ctx.defer().await?;
    let guild_id = ctx.guild_id().unwrap();
    let player = join(ctx).await?;

    let query = if query.starts_with("http") {
        query
    } else {
        SearchEngines::YouTube.to_query(&query)?
    };

    let loaded = ctx.data().lavalink.load_tracks(guild_id, &query).await?;

    let (tracks, msg): (Vec<TrackInQueue>, String) = match loaded.data {
        Some(TrackLoadData::Track(t)) => {
            let m = format!("Queued **{}** by {}", t.info.title, t.info.author);
            (vec![t.into()], m)
        }
        Some(TrackLoadData::Search(mut v)) if !v.is_empty() => {
            let t = v.remove(0);
            let m = format!("Queued **{}** by {}", t.info.title, t.info.author);
            (vec![t.into()], m)
        }
        Some(TrackLoadData::Playlist(p)) => {
            let m = format!("Queued playlist **{}** ({} tracks)", p.info.name, p.tracks.len());
            (p.tracks.into_iter().map(Into::into).collect(), m)
        }
        Some(TrackLoadData::Error(e)) => {
            ctx.say(format!("Load failed: {}", e.message)).await?;
            return Ok(());
        }
        _ => {
            ctx.say("Nothing found").await?;
            return Ok(());
        }
    };

    for t in tracks {
        player.queue(t)?;
    }

    // Starts playback if idle; no-op effect if something is already playing.
    if player.get_player().await?.track.is_none() && player.get_queue().get_count().await? > 0 {
        player.skip()?;
    }

    ctx.say(msg).await?;
    Ok(())
}

/// Skip the current track.
#[poise::command(slash_command, guild_only)]
async fn skip(ctx: Context<'_>) -> Result<(), Error> {
    let Some(p) = ctx.data().lavalink.get_player_context(ctx.guild_id().unwrap()) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    p.skip()?;
    ctx.say("Skipped").await?;
    Ok(())
}

/// Pause or resume.
#[poise::command(slash_command, guild_only)]
async fn pause(ctx: Context<'_>) -> Result<(), Error> {
    let Some(p) = ctx.data().lavalink.get_player_context(ctx.guild_id().unwrap()) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    let paused = p.get_player().await?.paused;
    p.set_pause(!paused).await?;
    ctx.say(if paused { "Resumed" } else { "Paused" }).await?;
    Ok(())
}

/// Set volume (0-200).
#[poise::command(slash_command, guild_only)]
async fn volume(ctx: Context<'_>, #[min = 0] #[max = 200] level: u16) -> Result<(), Error> {
    let Some(p) = ctx.data().lavalink.get_player_context(ctx.guild_id().unwrap()) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    p.set_volume(level).await?;
    ctx.say(format!("Volume {level}")).await?;
    Ok(())
}

/// Show the current track and the queue.
#[poise::command(slash_command, guild_only)]
async fn queue(ctx: Context<'_>) -> Result<(), Error> {
    let Some(p) = ctx.data().lavalink.get_player_context(ctx.guild_id().unwrap()) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    let mut out = String::new();
    if let Some(t) = p.get_player().await?.track {
        out += &format!("Now: **{}** ({})\n", t.info.title, fmt_ms(t.info.length));
    }
    for (i, t) in p.get_queue().get_queue().await?.iter().take(15).enumerate() {
        out += &format!("{}. {} ({})\n", i + 1, t.track.info.title, fmt_ms(t.track.info.length));
    }
    if out.is_empty() {
        out = "Queue is empty".into();
    }
    ctx.say(out).await?;
    Ok(())
}

/// Stop playback, clear the queue and leave.
#[poise::command(slash_command, guild_only, aliases("leave"))]
async fn stop(ctx: Context<'_>) -> Result<(), Error> {
    let guild_id = ctx.guild_id().unwrap();
    let data = ctx.data();
    if let Some(p) = data.lavalink.get_player_context(guild_id) {
        p.get_queue().clear()?;
    }
    data.lavalink.delete_player(guild_id).await?;
    data.songbird.remove(guild_id).await?;
    ctx.say("Stopped").await?;
    Ok(())
}

fn on_track_start() -> events::Events {
    events::Events {
        track_start: Some(|_, _, e| {
            Box::pin(async move { println!("Now playing in {:?}", e.guild_id) })
        }),
        ..Default::default()
    }
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt::init();

    let token = std::env::var("DISCORD_TOKEN")?;
    let ll_host = std::env::var("LAVALINK_HOST").unwrap_or_else(|_| "127.0.0.1:2333".into());
    let ll_pass = std::env::var("LAVALINK_PASSWORD")?;
    let guild: Option<u64> = std::env::var("GUILD_ID").ok().and_then(|g| g.parse().ok());

    let songbird = songbird::Songbird::serenity();
    let sb = songbird.clone();

    let framework = poise::Framework::builder()
        .options(poise::FrameworkOptions {
            commands: vec![play(), skip(), pause(), volume(), queue(), stop()],
            ..Default::default()
        })
        .setup(move |ctx, ready, framework| {
            Box::pin(async move {
                let node = NodeBuilder {
                    hostname: ll_host,
                    is_ssl: false,
                    events: events::Events::default(),
                    password: ll_pass,
                    user_id: ready.user.id.into(),
                    session_id: None,
                };
                let lavalink = LavalinkClient::new(
                    on_track_start(),
                    vec![node],
                    NodeDistributionStrategy::new(),
                )
                .await;

                // Guild commands update instantly; global ones can take up to an hour.
                match guild {
                    Some(g) => {
                        poise::builtins::register_in_guild(
                            ctx,
                            &framework.options().commands,
                            serenity::GuildId::new(g),
                        )
                        .await?
                    }
                    None => poise::builtins::register_globally(ctx, &framework.options().commands).await?,
                }
                Ok(Data { lavalink, songbird: sb })
            })
        })
        .build();

    let intents = serenity::GatewayIntents::GUILDS | serenity::GatewayIntents::GUILD_VOICE_STATES;
    let mut client = serenity::ClientBuilder::new(token, intents)
        .register_songbird_with(songbird)
        .framework(framework)
        .await?;
    client.start().await?;
    Ok(())
}
