import { describe, expect, it } from 'vitest';
import { Narrator, type AudioLike, type FadeClock } from '../src/audio/narrator';

class FakeAudio implements AudioLike {
  muted = false;
  volume = 1;
  /** Volume at each pause() and src change: a fade leaves it at 0. */
  volumeAtPause: number[] = [];
  volumeAtSrc: number[] = [];
  private _src = '';
  get src() {
    return this._src;
  }
  set src(v: string) {
    this.volumeAtSrc.push(this.volume);
    this._src = v;
  }
  paused = true;
  ended = false;
  currentTime = 0;
  /** Simulates the autoplay policy: refuse play() until a gesture. */
  blocked = false;
  plays = 0;
  private handlers = new Map<string, (() => void)[]>();
  addEventListener(type: string, fn: () => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }
  private fire(type: string) {
    for (const f of this.handlers.get(type) ?? []) f();
  }
  async play() {
    if (this.blocked) {
      const e = new Error('blocked');
      e.name = 'NotAllowedError';
      throw e;
    }
    this.plays++;
    this.paused = false;
    this.ended = false;
    this.fire('play');
  }
  pause() {
    this.volumeAtPause.push(this.volume);
    this.paused = true;
    this.fire('pause');
  }
  finish() {
    this.paused = true;
    this.ended = true;
    this.fire('ended');
  }
}

class MemoryStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const manifest = { clips: { globe: { file: 'globe.mp3', duration: 20 }, 'city:paris': { file: 'city-paris.mp3', duration: 23 }, 'poi:paris/louvre': { file: 'poi-paris-louvre.mp3', duration: 31 } } };
const fetchManifest = (async () => new Response(JSON.stringify(manifest))) as unknown as typeof fetch;
/** Fade time that moves on by each step's delay, the step running as a microtask: fades finish within an await or two. */
class StepClock implements FadeClock {
  t = 0;
  now = () => this.t;
  after = (ms: number, fn: () => void) => {
    this.t += ms;
    queueMicrotask(fn);
  };
}
/** Let fades and play() promises run. */
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};
const make = (store = new MemoryStore(), audio = new FakeAudio()) => ({
  n: new Narrator('https://site.test/audio/', audio, store, fetchManifest, { clock: new StepClock() }),
  audio,
  store,
});

describe('Narrator', () => {
  it('plays a clip from the manifest and replaces the current one', async () => {
    const { n, audio } = make();
    await n.play('globe');
    expect(audio.src).toBe('https://site.test/audio/globe.mp3');
    expect(n.state).toMatchObject({ clip: 'globe', playing: true });
    await n.play('city:paris');
    expect(audio.src).toBe('https://site.test/audio/city-paris.mp3');
    expect(n.state.clip).toBe('city:paris');
  });

  it('ensure() continues the same clip instead of restarting it', async () => {
    const { n, audio } = make();
    await n.play('poi:paris/louvre');
    audio.currentTime = 12;
    await n.ensure('poi:paris/louvre');
    expect(audio.currentTime).toBe(12);
    expect(audio.plays).toBe(1);
    await n.ensure('globe');
    expect(n.state.clip).toBe('globe');
  });

  it('remembers mute across narrators (scenes and visits) without stopping playback', async () => {
    const store = new MemoryStore();
    const a = make(store);
    await a.n.play('globe');
    a.n.toggleMute();
    expect(a.audio.muted).toBe(true);
    expect(a.n.state).toMatchObject({ muted: true, playing: true });
    await a.n.play('city:paris');
    expect(a.audio.muted).toBe(true);
    const b = make(store); // next visit
    expect(b.n.state.muted).toBe(true);
    expect(b.audio.muted).toBe(true);
    b.n.toggleMute();
    expect(make(store).n.state.muted).toBe(false);
  });

  it('pauses and resumes the current clip, replays a finished one, and a new clip plays normally', async () => {
    const { n, audio } = make();
    expect(n.state.clip).toBeNull();
    n.togglePause(); // nothing to pause: no-op
    await n.play('globe');
    n.togglePause();
    expect(n.state).toMatchObject({ paused: true, playing: false });
    n.togglePause();
    await Promise.resolve();
    expect(n.state).toMatchObject({ paused: false, playing: true });
    audio.finish();
    expect(n.state.ended).toBe(true);
    audio.currentTime = 20;
    n.togglePause(); // replay
    await Promise.resolve();
    expect(audio.currentTime).toBe(0);
    expect(n.state.playing).toBe(true);
    n.togglePause();
    await n.play('city:paris');
    expect(n.state.playing).toBe(true);
  });

  it('waits for a user gesture when autoplay is refused, then starts on unlock()', async () => {
    const audio = new FakeAudio();
    audio.blocked = true;
    const { n } = make(new MemoryStore(), audio);
    await n.play('globe');
    expect(n.state).toMatchObject({ clip: 'globe', pending: true, playing: false });
    audio.blocked = false;
    n.unlock();
    await Promise.resolve();
    await Promise.resolve();
    expect(n.state).toMatchObject({ pending: false, playing: true });
  });

  it('stops for unknown clips and on stop()', async () => {
    const { n } = make();
    await n.play('poi:nowhere/x');
    expect(n.state.clip).toBeNull();
    await n.play('globe');
    n.stop();
    expect(n.state).toMatchObject({ clip: null, playing: false });
  });

  it('fades a clip in when it starts, and out before it is replaced, stopped or paused', async () => {
    const { n, audio } = make();
    await n.play('globe');
    expect(audio.volume).toBeLessThan(1); // starts quiet...
    await settle();
    expect(audio.volume).toBe(1); // ...and fades in
    await n.play('city:paris'); // replacing: the old clip is silent before it pauses and the file changes
    expect(audio.volumeAtPause.at(-1)).toBe(0);
    expect(audio.volumeAtSrc.at(-1)).toBe(0);
    await settle();
    n.stop();
    expect(audio.paused).toBe(false); // still fading out
    await settle();
    expect(audio.paused).toBe(true);
    expect(audio.volumeAtPause.at(-1)).toBe(0);
    await n.play('globe');
    await settle();
    n.togglePause();
    expect(n.state.paused).toBe(true); // reported at once, while it fades
    await settle();
    expect(audio.paused).toBe(true);
    expect(audio.volumeAtPause.at(-1)).toBe(0);
    n.togglePause(); // resume fades back in
    await settle();
    expect(n.state.playing).toBe(true);
    expect(audio.volume).toBe(1);
  });

  it('resuming while a pause is still fading out cancels the pause', async () => {
    const { n, audio } = make();
    await n.play('globe');
    await settle();
    n.togglePause();
    await Promise.resolve(); // part-way through the fade
    n.togglePause();
    await settle();
    expect(audio.paused).toBe(false);
    expect(audio.volumeAtPause).toEqual([]);
    expect(n.state).toMatchObject({ playing: true, paused: false });
    expect(audio.volume).toBe(1);
  });
});
