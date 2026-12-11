// Voiceover for the scenes: one clip at a time, rendered offline by Kokoro-82M (tools/voice) to
// public/audio/<clip>.mp3, listed in public/audio/manifest.json.
//
// - play(id) replaces whatever is playing (narration never overlaps); ensure(id) leaves the clip alone if it is
//   already the current one (street view continues the place's clip from its card).
// - Mute silences playback without stopping it (unmuting resumes in place) and is remembered (localStorage), so
//   it carries over between scenes and visits. Pause applies to the current clip; a new clip plays normally.
// - Browsers refuse audio before the first user gesture: the clip then waits ("pending") and starts on unlock(),
//   which the shell calls on the first click, key or XR controller press.
// - Clips fade out when stopped, paused or replaced, and fade in when they start or resume, so switching places
//   never cuts a word off mid-sound. Steps use setTimeout: window.requestAnimationFrame stops during an XR session.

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
  volume: number;
  readonly paused: boolean;
  readonly ended: boolean;
  currentTime: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, fn: () => void): void;
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

const MUTED_KEY = 'gt:muted';

/** Time source for fades (a fake one in unit tests). */
export interface FadeClock {
  now(): number;
  after(ms: number, fn: () => void): void;
}

export interface FadeOptions {
  /** Fade-in when a clip starts or resumes, ms. */
  inMs: number;
  /** Fade-out before a clip stops, pauses or is replaced, ms. */
  outMs: number;
  clock: FadeClock;
}

const realClock: FadeClock = { now: () => performance.now(), after: (ms, fn) => void setTimeout(fn, ms) };
const FADE_STEP_MS = 16;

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
  /** Fading out towards a pause: reported as paused already, and a second toggle cancels it. */
  private pausing = false;
  /** Bumped by every fade, so a newer fade stops an older one. */
  private fadeRun = 0;
  private fades: FadeOptions;

  constructor(
    private baseUrl: string,
    private audio: AudioLike = new Audio(),
    private store: KeyValueStore | null = localStore(),
    private fetchFn: typeof fetch = (...a) => fetch(...a),
    fades: Partial<FadeOptions> = {},
  ) {
    super();
    this.fades = { inMs: 80, outMs: 150, clock: realClock, ...fades };
    this.muted = this.store?.getItem(MUTED_KEY) === '1';
    this.audio.muted = this.muted;
    for (const ev of ['play', 'playing', 'pause', 'ended']) this.audio.addEventListener(ev, () => this.changed());
  }

  get state(): NarratorState {
    const a = this.audio;
    return {
      clip: this.current,
      playing: !!this.current && !a.paused && !a.ended && !this.pending && !this.pausing,
      paused: !!this.current && (a.paused || this.pausing) && !a.ended && !this.pending,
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

  /**
   * Ramp the volume to `to` over `ms`. Resolves true when it got there, false when a newer fade took over.
   * (Browsers that ignore element volume, such as iOS Safari, just wait out the fade.)
   */
  private fade(to: number, ms: number): Promise<boolean> {
    const run = ++this.fadeRun;
    const a = this.audio;
    const from = a.volume;
    const { clock } = this.fades;
    if (ms <= 0 || from === to) {
      a.volume = to;
      return Promise.resolve(true);
    }
    const t0 = clock.now();
    return new Promise((resolve) => {
      const step = () => {
        if (run !== this.fadeRun) return resolve(false);
        const k = Math.min(1, (clock.now() - t0) / ms);
        a.volume = Math.min(1, Math.max(0, from + (to - from) * k));
        if (k >= 1) return resolve(true);
        clock.after(FADE_STEP_MS, step);
      };
      step();
    });
  }

  /** Fade the sounding clip out, then pause it (unless something else took over meanwhile). */
  private async fadeOutAndPause(): Promise<void> {
    const a = this.audio;
    if (a.paused || a.ended) return;
    if (await this.fade(0, this.fades.outMs)) a.pause();
  }

  /** Play a clip from the start, replacing the current one. Unknown clips just stop narration. */
  async play(id: string): Promise<void> {
    const token = ++this.token;
    this.current = id;
    this.pending = false;
    this.pausing = false;
    await Promise.all([this.fadeOutAndPause(), this.loadManifest()]);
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
    this.current = null;
    this.pending = false;
    this.pausing = false;
    void this.fadeOutAndPause();
    this.changed();
  }

  private async start(token: number) {
    this.pausing = false;
    this.fadeRun++; // stop a fade-out still running (resumed mid-pause): it must not pause now
    const a = this.audio;
    if (a.paused || a.ended) a.volume = 0; // fade in from silence; a still-sounding clip fades up from where it is
    try {
      await this.audio.play();
      if (token !== this.token) return;
      this.pending = false;
      void this.fade(1, this.fades.inMs);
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
    } else if (this.pending || a.paused || this.pausing) {
      void this.start(this.token);
    } else {
      this.pausing = true;
      this.changed();
      void this.fadeOutAndPause().then(() => {
        this.pausing = false;
        this.changed();
      });
    }
  }
}
