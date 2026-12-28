import {
  AudioPlayer,
  AudioPlayerStatus,
  AudioResource,
  StreamType,
  VoiceConnection,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
} from '@discordjs/voice';
import type { VoiceBasedChannel } from 'discord.js';
import { FILTERS, FilterName, Meta, relatedTrack, spawnAudio } from './audio.js';
import { updateYtDlp } from './update.js';
import { count } from './health.js';

const IDLE_LEAVE_MS = 3 * 60_000;
const ALONE_LEAVE_MS = 60_000;
export const MAX_QUEUE = 500;

export interface Snapshot {
  channelId: string;
  queue: Meta[];
  volume: number;
  loop: boolean;
  position: number;
}

/** One music session per guild: queue, voice connection and playback state. */
export class GuildPlayer {
  queue: Meta[] = [];
  history: Meta[] = [];
  volume = 1;
  loop = false;
  autoplay = false;
  maxQueue = MAX_QUEUE;
  /** 0 means no per-person limit. */
  perUser = 0;
  onPlayed: (m: Meta) => void = () => {};
  filter: FilterName = 'off';
  private dead = false;
  private player: AudioPlayer;
  private resource: AudioResource | null = null;
  private kill: (() => void) | null = null;
  private lastError: () => string = () => '';
  private userStop = false;
  /** The next track's pipeline, started early and paused by pipe backpressure until it is needed. */
  private prefetched: { url: string; filter: FilterName; audio: ReturnType<typeof spawnAudio> } | null = null;
  private prefetchTimer: NodeJS.Timeout | null = null;
  private attempts = 0;
  /** Called with a short message when a track fails or is skipped automatically. */
  notify: (msg: string) => void = () => {};
  private offset = 0;
  private pendingStart = 0;
  private restarting = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private aloneTimer: NodeJS.Timeout | null = null;
  onChange: () => void = () => {};

  constructor(private connection: VoiceConnection, public channelId: string, private onDestroy: () => void) {
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    connection.subscribe(this.player);
    // Leaves if nothing ever gets queued (e.g. the song lookup failed).
    this.idleTimer = setTimeout(() => this.destroy(), IDLE_LEAVE_MS);

    this.player.on(AudioPlayerStatus.Idle, () => this.advance());
    this.player.on('error', (e) => console.error('player error:', e.message));

    // Reconnect if Discord moves us; otherwise tear down.
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.destroy();
      }
    });
  }

  static async create(channel: VoiceBasedChannel, onDestroy: () => void): Promise<GuildPlayer> {
    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
    });
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch (e) {
      connection.destroy();
      throw new Error('Could not connect to the voice channel');
    }
    return new GuildPlayer(connection, channel.id, onDestroy);
  }

  get current(): Meta | undefined {
    return this.queue[0];
  }

  get paused(): boolean {
    return this.player.state.status === AudioPlayerStatus.Paused;
  }

  /** Seconds played of the current track. */
  get position(): number {
    return this.offset + Math.floor(((this.resource?.playbackDuration ?? 0) / 1000) * FILTERS[this.filter].speed);
  }

  /** Adds tracks and returns the queue position of the first one (0 means it starts now). */
  add(...metas: Meta[]): number {
    if (this.queue.length + metas.length > this.maxQueue) throw new Error(`The queue is full (max ${this.maxQueue} tracks)`);
    const by = metas[0]?.by;
    if (this.perUser && by !== 'Autoplay' && this.queue.filter((m) => m.by === by).length + metas.length > this.perUser) {
      throw new Error(`You can have up to ${this.perUser} tracks in the queue`);
    }
    this.clearIdle();
    const first = this.queue.length;
    this.queue.push(...metas);
    if (first === 0) this.playCurrent();
    else if (first === 1) this.schedulePrefetch();
    return first;
  }

  private playCurrent(): void {
    const meta = this.current;
    if (!meta) return;
    this.userStop = false;
    const pre = this.takePrefetched(meta.url);
    const { stream, kill, lastError } =
      pre && this.pendingStart === 0 ? pre : spawnAudio(meta.url, this.pendingStart, FILTERS[this.filter].af);
    if (pre && this.pendingStart !== 0) pre.kill();
    this.lastError = lastError;
    this.offset = this.pendingStart;
    this.pendingStart = 0;
    this.kill = kill;
    this.resource = createAudioResource(stream, { inputType: StreamType.Raw, inlineVolume: true });
    this.resource.volume?.setVolume(this.volume);
    this.player.play(this.resource);
    this.onChange();
    this.schedulePrefetch();
  }

  private takePrefetched(url: string) {
    const pre = this.prefetched;
    this.prefetched = null;
    if (!pre) return null;
    if (pre.url === url && pre.filter === this.filter) return pre.audio;
    pre.audio.kill();
    return null;
  }

  private dropPrefetch(): void {
    this.prefetched?.audio.kill();
    this.prefetched = null;
    if (this.prefetchTimer) clearTimeout(this.prefetchTimer);
    this.prefetchTimer = null;
  }

  /** Warms up queue[1] a few seconds after the current track starts (and re-targets when the queue changes). */
  private schedulePrefetch(): void {
    if (this.prefetchTimer) clearTimeout(this.prefetchTimer);
    const next = this.queue[1];
    if (this.prefetched && this.prefetched.url !== next?.url) this.dropPrefetch();
    if (!next || this.prefetched || next.url === this.current?.url) return;
    this.prefetchTimer = setTimeout(() => {
      this.prefetchTimer = null;
      const upcoming = this.queue[1];
      if (!upcoming || this.prefetched || this.dead) return;
      this.prefetched = {
        url: upcoming.url,
        filter: this.filter,
        audio: spawnAudio(upcoming.url, 0, FILTERS[this.filter].af, true),
      };
    }, 5_000);
  }

  private advance(): void {
    const playedMs = this.resource?.playbackDuration ?? 0;
    const userStop = this.userStop;
    this.userStop = false;
    this.kill?.();
    this.kill = null;
    this.resource = null;

    let failed = false;
    // A track that dies in its first seconds without anyone asking for it is a failure.
    if (!this.restarting && !userStop && this.current && playedMs < 2500 && this.offset === 0 && (this.current.duration ?? 99) > 5) {
      count('playbackFailures');
      const reason = this.lastError() || 'the stream ended immediately';
      if (this.attempts < 1) {
        this.attempts++;
        this.notify(`⚠️ **${this.current.title}** failed (${reason}). Retrying…`);
        updateYtDlp('playback failure');
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (this.current) this.playCurrent();
        }, 1500);
        return;
      }
      this.notify(`⏭ Skipped **${this.current.title}**: ${reason}`);
      failed = true;
    }
    this.attempts = 0;

    if (this.restarting) {
      this.restarting = false;
      this.playCurrent();
      return;
    }
    const done = this.queue.shift();
    if (done) {
      this.history.push(done);
      if (!failed) { count('tracksPlayed'); this.onPlayed(done); }
      if (this.history.length > 50) this.history.shift();
    }
    if (done && this.loop && !failed) this.queue.push(done);
    if (this.queue.length) this.playCurrent();
    else {
      this.onChange();
      this.idleTimer = setTimeout(() => this.destroy(), IDLE_LEAVE_MS);
      if (this.autoplay && done) void this.autoplayNext(done);
    }
  }

  private async autoplayNext(from: Meta): Promise<void> {
    try {
      const exclude = [...this.history, ...this.queue, from].map((m) => m.url);
      const next = await relatedTrack(from, exclude);
      if (this.dead || this.queue.length) return;
      if (!next) {
        this.notify('🎲 Autoplay found nothing related (it only works for YouTube tracks).');
        return;
      }
      this.add(next);
      this.notify(`🎲 Autoplay: **${next.title}**`);
    } catch (e) {
      this.notify(`🎲 Autoplay failed: ${(e as Error).message}`);
    }
  }

  setFilter(name: FilterName): void {
    const resume = this.position;
    this.filter = name;
    if (!this.current) return;
    this.pendingStart = resume;
    this.userStop = true;
    this.restarting = true;
    this.player.stop(true);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** Leaves after a short while when no humans are left in the voice channel. */
  setAlone(alone: boolean): void {
    if (!alone) {
      if (this.aloneTimer) clearTimeout(this.aloneTimer);
      this.aloneTimer = null;
    } else if (!this.aloneTimer) {
      this.aloneTimer = setTimeout(() => this.destroy(), ALONE_LEAVE_MS);
    }
  }

  /** Restarts the current track from the given second. */
  seek(sec: number): void {
    if (!this.current) throw new Error('Nothing is playing');
    this.pendingStart = Math.max(0, Math.floor(sec));
    this.userStop = true;
    this.restarting = true;
    this.player.stop(true);
  }

  previous(): Meta {
    const prev = this.history.pop();
    if (!prev) throw new Error('No previous track');
    this.clearIdle();
    this.queue.unshift(prev);
    this.pendingStart = 0;
    this.userStop = true;
    this.restarting = true;
    // With nothing playing there is no Idle event to wait for.
    if (this.queue.length === 1) this.advance();
    else this.player.stop(true);
    return prev;
  }

  snapshot(): Snapshot {
    return { channelId: this.channelId, queue: this.queue, volume: this.volume, loop: this.loop, position: this.position };
  }

  /** Re-queues a saved session and resumes the first track where it stopped. */
  restore(queue: Meta[], position: number): void {
    this.pendingStart = position;
    this.add(...queue);
  }

  skip(): void {
    if (!this.current) return;
    this.userStop = true;
    // During the retry wait nothing is playing, so there is no Idle event to wait for.
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.advance();
      return;
    }
    this.player.stop(true);
  }

  togglePause(): boolean {
    if (this.paused) this.player.unpause();
    else this.player.pause();
    return this.paused;
  }

  setVolume(v: number): void {
    this.volume = v;
    this.resource?.volume?.setVolume(v);
  }

  shuffle(): void {
    for (let i = this.queue.length - 1; i > 1; i--) {
      const j = 1 + Math.floor(Math.random() * i);
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    this.schedulePrefetch();
  }

  move(from: number, to: number): Meta | undefined {
    const n = this.queue.length;
    if (from < 1 || from >= n || to < 1 || to >= n) return undefined;
    const [m] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, m);
    this.schedulePrefetch();
    return m;
  }

  /** Drops everything before upcoming track `index`, then skips to it. */
  skipTo(index: number): Meta | undefined {
    if (index < 1 || index >= this.queue.length) return undefined;
    const target = this.queue[index];
    this.queue.splice(1, index - 1);
    this.skip();
    return target;
  }

  remove(index: number): Meta | undefined {
    if (index < 1 || index >= this.queue.length) return undefined;
    const removed = this.queue.splice(index, 1)[0];
    this.schedulePrefetch();
    return removed;
  }

  clear(): number {
    const n = this.queue.splice(1).length;
    this.schedulePrefetch();
    return n;
  }

  destroy(): void {
    this.dead = true;
    this.dropPrefetch();
    this.clearIdle();
    this.setAlone(false);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.queue = [];
    this.history = [];
    this.loop = false;
    this.player.removeAllListeners(AudioPlayerStatus.Idle);
    this.player.stop(true);
    this.kill?.();
    if (this.connection.state.status !== VoiceConnectionStatus.Destroyed) this.connection.destroy();
    this.onDestroy();
    this.onChange();
  }
}
