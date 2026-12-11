// App shell: one renderer and one XR session shared by every scene (globe → city → street view).
//
// Switching never navigates: a WebXR session can't survive a page load, and the Quest only lets
// a page start a session on a user action. go(id) prepares the target (loads it while the current
// scene keeps rendering), fades out, swaps, and fades back in.
//
// URLs: / shows the globe; #paris a city; #paris/eiffel-tower its street view (desktop back/forward
// work). ?xr=auto enters XR straight away (the Quest app's start URL: the launch is the user action).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { XRHost } from '../xr/xr-host';
import type { AppScene } from './scene';
import { Hud } from '../ui/hud';
import { NameTag } from '../xr/name-tag';
import { THEME } from '../theme/theme';
import { Narrator } from '../audio/narrator';

const FADE_S = 0.25;

export function createRenderer(): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.xr.enabled = true;
  const s = r.domElement.style;
  s.display = 'block';
  s.width = '100%';
  s.height = '100%';
  s.touchAction = 'none';
  return r;
}

export interface GoOptions {
  hash?: string;
  push?: boolean;
  /** Re-enter the active scene (e.g. street view opening another place). */
  force?: boolean;
  /** Runs when this switch actually starts (after any switch in progress), e.g. choosing the place to show. */
  before?: () => void;
}

export class AppShell {
  readonly renderer: THREE.WebGLRenderer;
  readonly host: XRHost;
  readonly root: HTMLElement;
  readonly hud: Hud;
  readonly environment: THREE.Texture;
  /** Scene voiceover (src/audio/narrator.ts), shared so mute carries over between scenes. */
  readonly narrator: Narrator;
  private scenes = new Map<string, AppScene>();
  private factories = new Map<string, () => AppScene>();
  active: AppScene | null = null;
  /** The scene shown before the active one (e.g. city intros don't replay when coming back from street view). */
  previous: AppScene | null = null;
  /** Id of the scene being switched to (public for tests). */
  switching: string | null = null;
  /** The latest navigation asked for during a switch; runs when it ends. */
  private queued: { id: string; opts: GoOptions; settle: (p: Promise<void>) => void } | null = null;
  private timer = new THREE.Timer();
  /** XR: a black sphere around the head; desktop: a DOM overlay. */
  private fader: THREE.Mesh;
  private fadeEl: HTMLDivElement;
  private fade = 0;
  private fadeTarget = 0;
  private fadeWaiters: (() => void)[] = [];
  /** XR: shown in front of the head while the next scene loads (the desktop spinner is invisible in a headset). */
  private loadingTag = new NameTag({ border: THEME.accent, text: THEME.text, bg: 'rgba(7,17,31,0.9)' });
  /** Turns a URL hash into a scene switch (set by the page). */
  router: ((hash: string) => void) | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.renderer = createRenderer();
    root.appendChild(this.renderer.domElement);
    // relative to the app's base (not the page): test harness pages live in subfolders
    const appBase = new URL(import.meta.env.BASE_URL, document.baseURI);
    this.host = new XRHost(this.renderer, new URL('xr-profiles', appBase).href.replace(/\/$/, ''));
    // Neutral studio reflections: lights the controller and hand models in every scene (street view has no lights).
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.host.environment = this.environment;
    this.narrator = new Narrator(new URL('audio/', appBase).href);
    // browsers only allow audio after a user gesture: start a waiting clip on the first click or key
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => this.narrator.unlock(), { capture: true });
    this.hud = new Hud(root, this);
    this.fader = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 24, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    this.fader.renderOrder = 100000;
    this.fader.frustumCulled = false;
    this.fader.visible = false;
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'app-fade';
    root.appendChild(this.fadeEl);

    this.host.on('start', () => {
      document.body.classList.add('xr-presenting');
      if (this.active) this.host.adopt(this.active.scene);
      this.active?.xrStart?.();
    });
    this.host.on('end', () => {
      document.body.classList.remove('xr-presenting');
      this.active?.xrEnd?.();
    });
    const canvas = this.renderer.domElement;
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave'] as const) {
      canvas.addEventListener(type, (e) => {
        if (!this.host.presenting) this.active?.pointer?.(e);
      });
    }
    canvas.addEventListener('wheel', (e) => {
      if (!this.host.presenting) this.active?.pointer?.(e);
    }, { passive: true });
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('popstate', () => this.router?.(location.hash));
    this.resize();
    this.renderer.setAnimationLoop((_, frame) => this.tick(frame));
  }

  private resize() {
    if (this.host.presenting) return;
    this.renderer.setSize(this.root.clientWidth || window.innerWidth, this.root.clientHeight || window.innerHeight, false);
  }

  /** Register a scene; it is built on first use. */
  add(id: string, make: () => AppScene): void {
    this.factories.set(id, make);
  }

  has(id: string): boolean {
    return this.factories.has(id);
  }

  scene<T extends AppScene = AppScene>(id: string): T | null {
    if (!this.scenes.has(id)) {
      const make = this.factories.get(id);
      if (!make) return null;
      const s = make();
      s.dom.hidden = true;
      this.root.appendChild(s.dom);
      this.scenes.set(id, s);
    }
    return this.scenes.get(id)! as T;
  }

  /**
   * Switch to a scene. Resolves once it is showing; rejects (and stays put) when the target can't load.
   * `force` re-enters the active scene (e.g. street view opening another place).
   */
  async go(id: string, opts: GoOptions = {}): Promise<void> {
    if (this.switching) {
      // Mid-switch (e.g. Back while a panorama loads): keep only the latest request and run it once this
      // switch ends. Dropping it left the URL on one scene and the screen on another.
      this.queued?.settle(Promise.resolve());
      return new Promise<void>((resolve, reject) => {
        this.queued = { id, opts, settle: (p) => void p.then(resolve, reject) };
      });
    }
    const { hash, push = true, force = false, before } = opts;
    if (this.active?.id === id && !force) return;
    const next = this.scene(id);
    if (!next) return;
    this.switching = id;
    this.hud.busy(true);
    try {
      before?.();
      await next.prepare?.();
      if (this.active) await this.fadeTo(1);
      this.active?.leave();
      if (this.active) {
        this.active.scene.remove(this.fader);
        this.active.dom.hidden = true;
      }
      this.previous = this.active;
      this.active = next;
      next.scene.add(this.fader);
      next.dom.hidden = false;
      if (this.host.presenting) this.host.adopt(next.scene);
      next.enter();
      const h = hash ?? '';
      // a newer request is waiting: it owns the URL now (Back already moved it)
      if (push && !this.queued && location.hash !== h) history.pushState(null, '', h ? h : location.pathname + location.search);
      document.title = next.title ? `${next.title} · Globe Traveller` : 'Globe Traveller';
      this.hud.setTitle(next.title);
      await this.fadeTo(0);
    } finally {
      this.switching = null;
      this.hud.busy(false);
      const q = this.queued;
      this.queued = null;
      if (q) q.settle(this.go(q.id, q.opts));
    }
  }

  private fadeTo(v: number): Promise<void> {
    this.fadeTarget = v;
    if (this.fade === v) return Promise.resolve();
    return new Promise((r) => this.fadeWaiters.push(r));
  }

  private tick(frame?: XRFrame) {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    if (this.host.presenting) this.host.updateHead(frame);
    if (this.fade !== this.fadeTarget) {
      const step = dt / FADE_S;
      this.fade = this.fadeTarget > this.fade ? Math.min(this.fadeTarget, this.fade + step) : Math.max(this.fadeTarget, this.fade - step);
      if (this.fade === this.fadeTarget) {
        const w = this.fadeWaiters;
        this.fadeWaiters = [];
        // Resolve after this frame renders, so the fully faded frame is shown first.
        queueMicrotask(() => w.forEach((f) => f()));
      }
    }
    (this.fader.material as THREE.MeshBasicMaterial).opacity = this.fade;
    this.fader.visible = this.fade > 0 && this.host.presenting;
    if (this.fader.visible) this.fader.position.copy(this.host.head.position);
    this.fadeEl.style.opacity = this.host.presenting ? '0' : String(this.fade);
    this.updateLoadingTag();
    this.active?.frame(dt, frame);
  }

  private updateLoadingTag() {
    const tag = this.loadingTag;
    const show = !!this.switching && this.host.presenting && this.host.head.valid && this.fade < 1 && !!this.active;
    if (!show) return tag.hide();
    if (tag.sprite.parent !== this.active!.scene) this.active!.scene.add(tag.sprite);
    const h = this.host.head;
    const at = new THREE.Vector3(0, -0.12, -1).applyQuaternion(h.quaternion).add(h.position);
    const dots = '.'.repeat(1 + (Math.floor(performance.now() / 400) % 3));
    tag.show(`Loading${dots}`, at, h.position, 0.04);
  }

  /** Quest app start (?xr=auto): enter XR without a click; quietly stays 2D when refused. */
  autoEnterXR(): void {
    this.host.enter().catch((err: unknown) => console.info('[xr] auto-enter skipped:', err instanceof Error ? err.message : err));
  }
}
