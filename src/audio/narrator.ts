// Voiceover for the scenes: one clip at a time, rendered offline by Kokoro-82M (tools/voice) to
// public/audio/<clip>.mp3, listed in public/audio/manifest.json.
//
// - play(id) replaces whatever is playing (narration never overlaps); ensure(id) leaves the clip alone if it is
//   already the current one (street view continues the place's clip from its card).
// - Mute silences playback without stopping it (unmuting resumes in place) and is remembered (localStorage), so
//   it carries over between scenes and visits. Pause applies to the current clip; a new clip plays normally.
// - Browsers refuse audio before the first user gesture: the clip then waits ("pending") and starts on unlock(),
//   which the shell calls on the first click, key or XR controller press.

import { Emitter } from '../core/events';

export interface NarratorState {
  clip: string | null;
  playing: boolean;
  /** Paused by the user (or waiting to resume). */
  paused: boolean;
  /** Waiting for a user gesture before the browser lets it play. */
  pending: boolean;
  ended: boolean;
  muted: boolean;
}

interface ClipInfo {
  file: string;
  duration: number;
}

/** The bits of HTMLAudioElement used here (a fake in unit tests). */
export interface AudioLike {
  src: string;
  muted: boolean;
  readonly paused: boolean;
  readonly ended: boolean;
  currentTime: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, fn: () => void): void;
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

const MUTED_KEY = 'gt:muted';

function localStore(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked (privacy mode, sandboxed iframe)
  }
}

export class Narrator extends Emitter<{ change: NarratorState }> {
  private clips: Record<string, ClipInfo> | null = null;
  private manifest: Promise<void> | null = null;
  private current: string | null = null;
  private pending = false;
  private token = 0;
  private muted: boolean;

  constructor(
    private baseUrl: string,
    private audio: AudioLike = new Audio(),
    private store: KeyValueStore | null = localStore(),
    private fetchFn: typeof fetch = (...a) => fetch(...a),
  ) {
    super();
    this.muted = this.store?.getItem(MUTED_KEY) === '1';
    this.audio.muted = this.muted;
    for (const ev of ['play', 'playing', 'pause', 'ended']) this.audio.addEventListener(ev, () => this.changed());
  }

  get state(): NarratorState {
    const a = this.audio;
    return {
      clip: this.current,
      playing: !!this.current && !a.paused && !a.ended && !this.pending,
      paused: !!this.current && a.paused && !a.ended && !this.pending,
      pending: this.pending,
      ended: !!this.current && a.ended,
      muted: this.muted,
    };
  }

  private changed() {
    this.emit('change', this.state);
  }

  private loadManifest(): Promise<void> {
    this.manifest ??= this.fetchFn(new URL('manifest.json', this.baseUrl).href)
      .then((r) => (r.ok ? r.json() : { clips: {} }))
      .then((m: { clips?: Record<string, ClipInfo> }) => {
        this.clips = m.clips ?? {};
      })
      .catch(() => {
        this.clips = {}; // offline before the manifest was cached: no narration, no errors
      });
    return this.manifest;
  }

  /** Play a clip from the start, replacing the current one. Unknown clips just stop narration. */
  async play(id: string): Promise<void> {
    const token = ++this.token;
    this.audio.pause();
    this.current = id;
    this.pending = false;
    await this.loadManifest();
    if (token !== this.token) return; // another clip was asked for meanwhile
    const info = this.clips?.[id];
    if (!info) {
      this.current = null;
      this.changed();
      return;
    }
    this.audio.src = new URL(info.file, this.baseUrl).href;
    this.audio.currentTime = 0;
    this.changed();
    await this.start(token);
  }

  /** Play `id` unless it is already the current clip (playing, paused or finished). */
  ensure(id: string): Promise<void> {
    return this.current === id ? Promise.resolve() : this.play(id);
  }

  stop(): void {
    this.token++;
    this.audio.pause();
    this.current = null;
    this.pending = false;
    this.changed();
  }

  private async start(token: number) {
    try {
      await this.audio.play();
      if (token === this.token) this.pending = false;
    } catch (err) {
      if (token !== this.token) return; // replaced while starting (AbortError)
      // NotAllowedError: no user gesture yet; wait for unlock()
      this.pending = (err as DOMException)?.name === 'NotAllowedError';
    }
    this.changed();
  }

  /** A user gesture happened: start a clip that the browser refused to autoplay. */
  unlock(): void {
    if (this.pending && this.current) void this.start(this.token);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.muted = muted;
    try {
      this.store?.setItem(MUTED_KEY, muted ? '1' : '0');
    } catch {
      /* storage full or blocked: mute still applies for this visit */
    }
    this.changed();
  }

  toggleMute(): void {
    this.setMuted(!this.muted);
  }

  /** Pause or resume the current clip; a finished clip plays again from the start. */
  togglePause(): void {
    if (!this.current) return;
    const a = this.audio;
    if (a.ended) {
      a.currentTime = 0;
      void this.start(this.token);
    } else if (this.pending || a.paused) {
      void this.start(this.token);
    } else {
      a.pause();
      this.changed();
    }
  }
}
