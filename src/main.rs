use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
    time::Duration,
};

use poise::serenity_prelude::{
    self as serenity, ButtonStyle, CreateActionRow, CreateButton, CreateEmbed, CreateEmbedFooter,
    CreateInteractionResponse, EditMessage, GuildId,
};
use rand::seq::SliceRandom;
use songbird::{
    input::{ChildContainer, Input},
    tracks::PlayMode,
    Event, EventContext, EventHandler, SerenityInit, TrackEvent,
};
use uuid::Uuid;

type Error = Box<dyn std::error::Error + Send + Sync>;
type Context<'a> = poise::Context<'a, Data, Error>;
type CallRef = Arc<tokio::sync::Mutex<songbird::Call>>;

#[derive(Clone)]
struct Meta {
    title: String,
    url: String,
    duration: Option<u64>,
    thumbnail: Option<String>,
    by: String,
}

#[derive(Default)]
struct Shared {
    meta: Mutex<HashMap<Uuid, Meta>>,
    volume: Mutex<HashMap<GuildId, f32>>,
    looping: Mutex<HashSet<GuildId>>,
}

struct Data {
    songbird: Arc<songbird::Songbird>,
    shared: Arc<Shared>,
}

fn fmt_time(secs: u64) -> String {
    let (h, m, s) = (secs / 3600, secs / 60 % 60, secs % 60);
    if h > 0 { format!("{h}:{m:02}:{s:02}") } else { format!("{m}:{s:02}") }
}

/// Ask yt-dlp for the first match's details.
async fn resolve(target: &str, by: String) -> Result<Meta, Error> {
    let out = tokio::process::Command::new("yt-dlp")
        .args([
            "--no-playlist", "--playlist-items", "1",
            "--print", "%(title)s", "--print", "%(webpage_url)s",
            "--print", "%(duration)s", "--print", "%(thumbnail)s",
            target,
        ])
        .output()
        .await
        .map_err(|e| format!("yt-dlp not available: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Could not load that: {}", err.lines().last().unwrap_or("unknown error")).into());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut l = text.lines();
    let title = l.next().ok_or("No results")?.to_string();
    let url = l.next().ok_or("No results")?.to_string();
    let duration = l.next().and_then(|d| d.parse::<f64>().ok()).map(|d| d as u64);
    let thumbnail = l.next().filter(|t| t.starts_with("http")).map(str::to_string);
    Ok(Meta { title, url, duration, thumbnail, by })
}

/// yt-dlp downloads the best audio and ffmpeg decodes it, which also handles HLS streams.
fn spawn_audio(url: &str) -> Result<Input, Error> {
    use std::process::{Command, Stdio};
    let mut ytdlp = Command::new("yt-dlp")
        .args(["-q", "--no-playlist", "-f", "ba/b", "-o", "-", url])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let ffmpeg = Command::new("ffmpeg")
        .args(["-loglevel", "error", "-i", "pipe:0", "-vn", "-ac", "2", "-ar", "48000", "-f", "flac", "pipe:1"])
        .stdin(Stdio::from(ytdlp.stdout.take().ok_or("no yt-dlp stdout")?))
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    Ok(ChildContainer::new(vec![ytdlp, ffmpeg]).into())
}

/// Cleans up finished tracks and re-queues them when loop is on.
#[derive(Clone)]
struct OnEnd {
    call: CallRef,
    shared: Arc<Shared>,
    guild: GuildId,
}

#[serenity::async_trait]
impl EventHandler for OnEnd {
    async fn act(&self, ctx: &EventContext<'_>) -> Option<Event> {
        let EventContext::Track(list) = ctx else { return None };
        for (state, handle) in list.iter() {
            let meta = self.shared.meta.lock().unwrap().remove(&handle.uuid());
            let looping = self.shared.looping.lock().unwrap().contains(&self.guild);
            let played = state.playing == PlayMode::End && state.position > Duration::ZERO;
            if let (true, true, Some(m)) = (looping, played, meta) {
                let _ = enqueue(&self.shared, &self.call, self.guild, m).await;
            }
        }
        None
    }
}

/// Starts the track (or queues it behind the current one) and returns its queue position.
async fn enqueue(shared: &Arc<Shared>, call: &CallRef, guild: GuildId, meta: Meta) -> Result<usize, Error> {
    let input = spawn_audio(&meta.url)?;
    let volume = shared.volume.lock().unwrap().get(&guild).copied().unwrap_or(1.0);
    let mut c = call.lock().await;
    let position = c.queue().len();
    let handle = c.enqueue_input(input).await;
    drop(c);
    let _ = handle.set_volume(volume);
    shared.meta.lock().unwrap().insert(handle.uuid(), meta);
    let _ = handle.add_event(
        Event::Track(TrackEvent::End),
        OnEnd { call: call.clone(), shared: shared.clone(), guild },
    );
    Ok(position)
}

async fn join(ctx: Context<'_>) -> Result<CallRef, Error> {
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

fn get_call(ctx: Context<'_>) -> Result<CallRef, Error> {
    ctx.data()
        .songbird
        .get(ctx.guild_id().ok_or("Use this in a server")?)
        .ok_or_else(|| "Nothing is playing".into())
}

async fn is_paused(call: &CallRef) -> bool {
    let current = call.lock().await.queue().current();
    match current {
        Some(t) => t.get_info().await.map(|i| i.playing == PlayMode::Pause).unwrap_or(false),
        None => false,
    }
}

async fn toggle_pause(call: &CallRef) -> Result<bool, Error> {
    let q = { call.lock().await.queue().clone() };
    if is_paused(call).await {
        q.resume()?;
        Ok(false)
    } else {
        q.pause()?;
        Ok(true)
    }
}

fn buttons(paused: bool, looping: bool) -> Vec<CreateActionRow> {
    vec![CreateActionRow::Buttons(vec![
        CreateButton::new("np_pause")
            .label(if paused { "▶ Resume" } else { "⏸ Pause" })
            .style(ButtonStyle::Primary),
        CreateButton::new("np_skip").label("⏭ Skip").style(ButtonStyle::Secondary),
        CreateButton::new("np_loop")
            .label(if looping { "🔁 Loop: on" } else { "🔁 Loop: off" })
            .style(if looping { ButtonStyle::Success } else { ButtonStyle::Secondary }),
        CreateButton::new("np_stop").label("⏹ Stop").style(ButtonStyle::Danger),
    ])]
}

/// Builds the "now playing" panel. None when nothing is playing.
async fn panel(shared: &Shared, call: &CallRef, guild: GuildId) -> Option<(CreateEmbed, Vec<CreateActionRow>)> {
    let (current, waiting) = {
        let c = call.lock().await;
        (c.queue().current()?, c.queue().len().saturating_sub(1))
    };
    let info = current.get_info().await.ok()?;
    let meta = shared.meta.lock().unwrap().get(&current.uuid()).cloned()?;
    let paused = info.playing == PlayMode::Pause;
    let looping = shared.looping.lock().unwrap().contains(&guild);
    let volume = shared.volume.lock().unwrap().get(&guild).copied().unwrap_or(1.0);

    let pos = info.position.as_secs();
    let bar = match meta.duration {
        Some(total) if total > 0 => {
            let at = ((pos.min(total) as f64 / total as f64) * 20.0) as usize;
            format!("`{}` {}🔘{} `{}`", fmt_time(pos), "▬".repeat(at), "▬".repeat(20 - at.min(20)), fmt_time(total))
        }
        _ => format!("`{}` 🔴 live / unknown length", fmt_time(pos)),
    };
    let state = if paused { "⏸ Paused" } else { "▶ Now playing" };
    let mut embed = CreateEmbed::new()
        .author(serenity::CreateEmbedAuthor::new(state))
        .title(&meta.title)
        .url(&meta.url)
        .description(bar)
        .colour(if paused { 0xF0B232 } else { 0x5865F2 })
        .footer(CreateEmbedFooter::new(format!(
            "Requested by {} • Volume {}% • {} up next",
            meta.by,
            (volume * 100.0).round() as u32,
            waiting
        )));
    if let Some(t) = &meta.thumbnail {
        embed = embed.thumbnail(t);
    }
    Some((embed, buttons(paused, looping)))
}

/// Refreshes the panel every few seconds until the queue is empty or the message is gone.
fn keep_updating(http: Arc<serenity::Http>, msg: serenity::Message, shared: Arc<Shared>, call: CallRef, guild: GuildId) {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            let edit = match panel(&shared, &call, guild).await {
                Some((embed, rows)) => EditMessage::new().embed(embed).components(rows),
                None => {
                    let done = CreateEmbed::new().description("⏹ Playback finished").colour(0x747F8D);
                    let _ = msg.channel_id.edit_message(&http, msg.id, EditMessage::new().embed(done).components(vec![])).await;
                    break;
                }
            };
            if msg.channel_id.edit_message(&http, msg.id, edit).await.is_err() {
                break;
            }
        }
    });
}

async fn send_panel(ctx: Context<'_>, call: &CallRef) -> Result<(), Error> {
    let guild = ctx.guild_id().ok_or("Use this in a server")?;
    let Some((embed, rows)) = panel(&ctx.data().shared, call, guild).await else {
        ctx.say("Nothing is playing").await?;
        return Ok(());
    };
    let reply = ctx.send(poise::CreateReply::default().embed(embed).components(rows)).await?;
    let msg = reply.into_message().await?;
    keep_updating(ctx.serenity_context().http.clone(), msg, ctx.data().shared.clone(), call.clone(), guild);
    Ok(())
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
    let guild = ctx.guild_id().unwrap();

    let target = if query.starts_with("http") {
        query
    } else {
        match source.unwrap_or(Source::YouTube) {
            Source::YouTube => format!("ytsearch1:{query}"),
            Source::SoundCloud => format!("scsearch1:{query}"),
        }
    };

    let meta = resolve(&target, ctx.author().name.clone()).await?;
    let (title, url, duration, thumb) = (meta.title.clone(), meta.url.clone(), meta.duration, meta.thumbnail.clone());
    let position = enqueue(&ctx.data().shared, &call, guild, meta).await?;

    if position == 0 {
        // Give the track a moment to start so the panel shows real state.
        tokio::time::sleep(Duration::from_millis(800)).await;
        return send_panel(ctx, &call).await;
    }
    let mut embed = CreateEmbed::new()
        .author(serenity::CreateEmbedAuthor::new("➕ Added to queue"))
        .title(title)
        .url(url)
        .description(format!(
            "Position **#{position}**{}",
            duration.map(|d| format!(" • `{}`", fmt_time(d))).unwrap_or_default()
        ))
        .colour(0x57F287);
    if let Some(t) = thumb {
        embed = embed.thumbnail(t);
    }
    ctx.send(poise::CreateReply::default().embed(embed)).await?;
    Ok(())
}

/// Show what's playing, with a live progress bar and buttons.
#[poise::command(slash_command, guild_only, rename = "nowplaying")]
async fn nowplaying(ctx: Context<'_>) -> Result<(), Error> {
    ctx.defer().await?;
    let call = get_call(ctx)?;
    send_panel(ctx, &call).await
}

/// Show the queue.
#[poise::command(slash_command, guild_only)]
async fn queue(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    let tracks = call.lock().await.queue().current_queue();
    if tracks.is_empty() {
        ctx.say("Queue is empty").await?;
        return Ok(());
    }
    let (mut lines, mut total) = (String::new(), 0u64);
    {
        let meta = ctx.data().shared.meta.lock().unwrap();
        for (i, t) in tracks.iter().enumerate() {
            let Some(m) = meta.get(&t.uuid()) else { continue };
            total += m.duration.unwrap_or(0);
            if i > 10 {
                continue;
            }
            let dur = m.duration.map(fmt_time).unwrap_or_else(|| "?".into());
            lines += &if i == 0 {
                format!("▶ **{}** `{dur}`\n\n", m.title)
            } else {
                format!("`{i}.` {} `{dur}`\n", m.title)
            };
        }
    }
    if tracks.len() > 11 {
        lines += &format!("…and {} more\n", tracks.len() - 11);
    }
    let embed = CreateEmbed::new()
        .title("Queue")
        .description(lines)
        .colour(0x5865F2)
        .footer(CreateEmbedFooter::new(format!("{} tracks • {} total", tracks.len(), fmt_time(total))));
    ctx.send(poise::CreateReply::default().embed(embed)).await?;
    Ok(())
}

/// Skip the current track.
#[poise::command(slash_command, guild_only)]
async fn skip(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    call.lock().await.queue().skip()?;
    ctx.say("⏭ Skipped").await?;
    Ok(())
}

/// Pause playback.
#[poise::command(slash_command, guild_only)]
async fn pause(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    if !is_paused(&call).await {
        toggle_pause(&call).await?;
    }
    ctx.say("⏸ Paused").await?;
    Ok(())
}

/// Resume playback.
#[poise::command(slash_command, guild_only)]
async fn resume(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    if is_paused(&call).await {
        toggle_pause(&call).await?;
    }
    ctx.say("▶ Resumed").await?;
    Ok(())
}

/// Set the volume (0-200%).
#[poise::command(slash_command, guild_only)]
async fn volume(ctx: Context<'_>, #[min = 0] #[max = 200] percent: u32) -> Result<(), Error> {
    let call = get_call(ctx)?;
    let v = percent as f32 / 100.0;
    ctx.data().shared.volume.lock().unwrap().insert(ctx.guild_id().unwrap(), v);
    let current = call.lock().await.queue().current();
    if let Some(t) = current {
        t.set_volume(v)?;
    }
    ctx.say(format!("🔊 Volume {percent}%")).await?;
    Ok(())
}

/// Loop the queue: finished tracks go back to the end.
#[poise::command(slash_command, guild_only, rename = "loop")]
async fn loop_cmd(ctx: Context<'_>) -> Result<(), Error> {
    get_call(ctx)?;
    let on = toggle_loop(&ctx.data().shared, ctx.guild_id().unwrap());
    ctx.say(if on { "🔁 Loop on" } else { "Loop off" }).await?;
    Ok(())
}

fn toggle_loop(shared: &Shared, guild: GuildId) -> bool {
    let mut set = shared.looping.lock().unwrap();
    if !set.remove(&guild) {
        set.insert(guild);
        return true;
    }
    false
}

/// Shuffle the upcoming tracks.
#[poise::command(slash_command, guild_only)]
async fn shuffle(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    call.lock().await.queue().modify_queue(|q| {
        let s = q.make_contiguous();
        if s.len() > 2 {
            s[1..].shuffle(&mut rand::thread_rng());
        }
    });
    ctx.say("🔀 Shuffled").await?;
    Ok(())
}

/// Remove a track from the queue by its number (see /queue).
#[poise::command(slash_command, guild_only)]
async fn remove(ctx: Context<'_>, #[min = 1] number: usize) -> Result<(), Error> {
    let call = get_call(ctx)?;
    let removed = call.lock().await.queue().dequeue(number);
    let Some(q) = removed else {
        ctx.say("No track with that number").await?;
        return Ok(());
    };
    let _ = q.stop();
    ctx.say(format!("🗑 Removed track #{number}")).await?;
    Ok(())
}

/// Clear the upcoming tracks (keeps the current one).
#[poise::command(slash_command, guild_only)]
async fn clear(ctx: Context<'_>) -> Result<(), Error> {
    let call = get_call(ctx)?;
    let upcoming: Vec<_> = {
        let c = call.lock().await;
        let mut v = Vec::new();
        while let Some(q) = c.queue().dequeue(1) {
            v.push(q);
        }
        v
    };
    for q in &upcoming {
        let _ = q.stop();
    }
    ctx.say(format!("🧹 Cleared {} tracks", upcoming.len())).await?;
    Ok(())
}

async fn stop_all(shared: &Shared, songbird: &songbird::Songbird, guild: GuildId) {
    shared.looping.lock().unwrap().remove(&guild);
    if let Some(call) = songbird.get(guild) {
        call.lock().await.queue().stop();
    }
    let _ = songbird.remove(guild).await;
}

/// Stop playback, clear the queue and leave.
#[poise::command(slash_command, guild_only)]
async fn stop(ctx: Context<'_>) -> Result<(), Error> {
    stop_all(&ctx.data().shared, &ctx.data().songbird, ctx.guild_id().unwrap()).await;
    ctx.say("⏹ Stopped").await?;
    Ok(())
}

/// Handles the panel buttons.
async fn on_event(
    ctx: &serenity::Context,
    event: &serenity::FullEvent,
    data: &Data,
) -> Result<(), Error> {
    let serenity::FullEvent::InteractionCreate { interaction } = event else { return Ok(()) };
    let Some(c) = interaction.as_message_component() else { return Ok(()) };
    let Some(guild) = c.guild_id else { return Ok(()) };
    let Some(call) = data.songbird.get(guild) else {
        c.create_response(&ctx.http, CreateInteractionResponse::Acknowledge).await?;
        return Ok(());
    };
    match c.data.custom_id.as_str() {
        "np_pause" => {
            toggle_pause(&call).await?;
        }
        "np_skip" => {
            let _ = call.lock().await.queue().skip();
        }
        "np_loop" => {
            toggle_loop(&data.shared, guild);
        }
        "np_stop" => stop_all(&data.shared, &data.songbird, guild).await,
        _ => {}
    }
    // Show the change right away instead of waiting for the next refresh.
    let response = match panel(&data.shared, &call, guild).await {
        Some((embed, rows)) => CreateInteractionResponse::UpdateMessage(
            serenity::CreateInteractionResponseMessage::new().embed(embed).components(rows),
        ),
        None => CreateInteractionResponse::Acknowledge,
    };
    c.create_response(&ctx.http, response).await?;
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
            commands: vec![
                play(), nowplaying(), queue(), skip(), pause(), resume(), volume(), loop_cmd(), shuffle(),
                remove(), clear(), stop(),
            ],
            event_handler: |ctx, event, _fw, data| Box::pin(on_event(ctx, event, data)),
            on_error: |err| {
                Box::pin(async move {
                    match err {
                        poise::FrameworkError::Command { error, ctx, .. } => {
                            let _ = ctx.say(format!("⚠️ {error}")).await;
                        }
                        other => {
                            let _ = poise::builtins::on_error(other).await;
                        }
                    }
                })
            },
            ..Default::default()
        })
        .setup(move |ctx, _ready, framework| {
            Box::pin(async move {
                // Guild commands update instantly; global ones can take up to an hour.
                match guild {
                    Some(g) => {
                        poise::builtins::register_in_guild(ctx, &framework.options().commands, GuildId::new(g)).await?
                    }
                    None => poise::builtins::register_globally(ctx, &framework.options().commands).await?,
                }
                Ok(Data { songbird: sb, shared: Arc::new(Shared::default()) })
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
