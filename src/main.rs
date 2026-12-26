use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use poise::serenity_prelude as serenity;
use songbird::{input::YoutubeDl, SerenityInit};
use uuid::Uuid;

struct Data {
    songbird: Arc<songbird::Songbird>,
    http: reqwest::Client,
    titles: Mutex<HashMap<Uuid, String>>,
}

type Error = Box<dyn std::error::Error + Send + Sync>;
type Context<'a> = poise::Context<'a, Data, Error>;

/// Join the caller's voice channel (or reuse the existing call).
async fn join(ctx: Context<'_>) -> Result<Arc<tokio::sync::Mutex<songbird::Call>>, Error> {
    let guild_id = ctx.guild_id().ok_or("Use this in a server")?;
    let manager = &ctx.data().songbird;
    if let Some(call) = manager.get(guild_id) {
        return Ok(call);
    }
    let channel_id = {
        let guild = ctx.guild().ok_or("Guild not cached")?;
        guild
            .voice_states
            .get(&ctx.author().id)
            .and_then(|vs| vs.channel_id)
            .ok_or("Join a voice channel first")?
    };
    Ok(manager.join(guild_id, channel_id).await?)
}

fn call(ctx: Context<'_>) -> Option<Arc<tokio::sync::Mutex<songbird::Call>>> {
    ctx.data().songbird.get(ctx.guild_id()?)
}

#[derive(poise::ChoiceParameter)]
enum Source {
    YouTube,
    SoundCloud,
}

/// Play a song or link (YouTube, SoundCloud, and anything yt-dlp supports).
#[poise::command(slash_command, guild_only)]
async fn play(
    ctx: Context<'_>,
    #[description = "Search or URL"] query: String,
    #[description = "Where to search (default YouTube)"] source: Option<Source>,
) -> Result<(), Error> {
    ctx.defer().await?;
    let call = join(ctx).await?;

    let target = if query.starts_with("http") {
        query
    } else {
        match source.unwrap_or(Source::YouTube) {
            Source::YouTube => format!("ytsearch1:{query}"),
            Source::SoundCloud => format!("scsearch1:{query}"),
        }
    };

    let mut src = YoutubeDl::new(ctx.data().http.clone(), target);
    let meta = {
        use songbird::input::Compose;
        src.aux_metadata().await
    }
    .map_err(|e| format!("Could not load that: {e}"))?;
    let title = meta.title.unwrap_or_else(|| "Unknown".into());
    let handle = call.lock().await.enqueue_input(src.into()).await;
    ctx.data().titles.lock().unwrap().insert(handle.uuid(), title.clone());

    ctx.say(format!("Queued **{title}**")).await?;
    Ok(())
}

/// Skip the current track.
#[poise::command(slash_command, guild_only)]
async fn skip(ctx: Context<'_>) -> Result<(), Error> {
    let Some(call) = call(ctx) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    call.lock().await.queue().skip()?;
    ctx.say("Skipped").await?;
    Ok(())
}

/// Pause or resume.
#[poise::command(slash_command, guild_only)]
async fn pause(ctx: Context<'_>) -> Result<(), Error> {
    let Some(call) = call(ctx) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    let current = call.lock().await.queue().current();
    let Some(track) = current else {
        ctx.say("Nothing is playing").await?;
        return Ok(());
    };
    if track.get_info().await?.playing == songbird::tracks::PlayMode::Pause {
        track.play()?;
        ctx.say("Resumed").await?;
    } else {
        track.pause()?;
        ctx.say("Paused").await?;
    }
    Ok(())
}

/// Show the queue.
#[poise::command(slash_command, guild_only)]
async fn queue(ctx: Context<'_>) -> Result<(), Error> {
    let Some(call) = call(ctx) else {
        ctx.say("Not playing").await?;
        return Ok(());
    };
    let tracks = call.lock().await.queue().current_queue();
    let mut out = String::new();
    {
        let titles = ctx.data().titles.lock().unwrap();
        for (i, t) in tracks.iter().take(15).enumerate() {
            let name = titles.get(&t.uuid()).map(String::as_str).unwrap_or("?");
            out += &if i == 0 { format!("Now: **{name}**\n") } else { format!("{i}. {name}\n") };
        }
    }
    ctx.say(if out.is_empty() { "Queue is empty".into() } else { out }).await?;
    Ok(())
}

/// Stop playback, clear the queue and leave.
#[poise::command(slash_command, guild_only)]
async fn stop(ctx: Context<'_>) -> Result<(), Error> {
    let guild_id = ctx.guild_id().unwrap();
    if let Some(call) = call(ctx) {
        call.lock().await.queue().stop();
    }
    ctx.data().songbird.remove(guild_id).await?;
    ctx.data().titles.lock().unwrap().clear();
    ctx.say("Stopped").await?;
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt::init();

    let token = std::env::var("DISCORD_TOKEN")?;
    let guild: Option<u64> = std::env::var("GUILD_ID").ok().and_then(|g| g.parse().ok());

    let songbird = songbird::Songbird::serenity();
    let sb = songbird.clone();

    let framework = poise::Framework::builder()
        .options(poise::FrameworkOptions {
            commands: vec![play(), skip(), pause(), queue(), stop()],
            ..Default::default()
        })
        .setup(move |ctx, _ready, framework| {
            Box::pin(async move {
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
                Ok(Data { songbird: sb, http: reqwest::Client::new(), titles: Default::default() })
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
