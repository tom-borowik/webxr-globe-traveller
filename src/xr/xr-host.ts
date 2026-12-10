// One WebXR session per renderer, shared by every scene that renders with it.
//
// The app shell switches scenes (menu ↔ model) inside a single session: a session is
// bound to one page and GL context, and the Quest only lets a page start one on a user
// action. So the session, the reference space and the controller / hand objects live
// here, created once; the active scene adopts the controller objects into its
// THREE.Scene and receives their input through `handler`.
//
// Standalone viewers (embed.html, <step-explorer>) get a host of their own through
// XRManager, so they behave exactly as before.

import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js';
import { Emitter } from '../core/events';

export type XRMode = 'immersive-ar' | 'immersive-vr';

/** A controller (or tracked hand) slot. Objects are stable; `source` changes as devices connect. */
export interface XRHostHand {
  index: number;
  ray: THREE.Group;
  grip: THREE.Group;
  hand: THREE.Group;
  line: THREE.Line;
  source: XRInputSource | null;
  hitTest: XRHitTestSource | null;
}

/** Receives input for the active scene. Indices refer to `XRHost.hands`. */
export interface XRInputHandler {
  onSelectStart(i: number): void;
  onSelectEnd(i: number): void;
  onSqueezeStart(i: number): void;
  onSqueezeEnd(i: number): void;
}

export interface XRHostEvents extends Record<string, unknown> {
  start: { session: XRSession; mode: XRMode };
  end: Record<string, never>;
  /** The user reset their view (Quest: hold the Meta button): the reference space origin moved to
   * where they stand and face, so anything placed "in front of the user" must be placed again. */
  reset: Record<string, never>;
}

export class XRHost extends Emitter<XRHostEvents> {
  mode: XRMode | null = null;
  session: XRSession | null = null;
  /** false when the runtime only granted 'local' space (origin at the head, not the floor). */
  floorSpace = true;
  hands: XRHostHand[] = [];
  handler: XRInputHandler | null = null;
  /**
   * AR: see the room (true) or a virtual background (false). One setting for the whole
   * session, so it carries from the menu into each model and back.
   */
  passthrough = true;
  /**
   * The head: centre between the eyes, and where it looks. Use this for anything placed
   * "in front of the user". three.js' XR camera (renderer.xr.getCamera()) takes its pose
   * from the first view, i.e. the LEFT eye, which puts things ~3 cm left (more on headsets
   * whose eye views are canted outward). Updated from the viewer pose by updateHead().
   */
  readonly head = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), valid: false };
  /**
   * Reflections for the controller models (Meta's Quest Touch Plus GLBs from the WebXR input profiles are
   * metallic: without an environment map they render black). Set by the shell before a session starts.
   */
  environment: THREE.Texture | null = null;
  /** Base URL of bundled controller/hand models, or null to use three.js' CDN default; undefined = not looked up yet. */
  private profilesBase: string | null | undefined = undefined;

  /**
   * @param profilesUrl where the site's bundled controller/hand profiles would be
   *   (<site>/xr-profiles); checked once, the CDN is used when they're missing.
   */
  constructor(
    readonly renderer: THREE.WebGLRenderer,
    private profilesUrl: string,
  ) {
    super();
  }

  get presenting(): boolean {
    return !!this.session;
  }

  async supported(): Promise<XRMode | null> {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || !window.isSecureContext) return null;
    try {
      if (await xr.isSessionSupported('immersive-ar')) return (this.mode = 'immersive-ar');
      if (await xr.isSessionSupported('immersive-vr')) return (this.mode = 'immersive-vr');
    } catch {
      /* feature policy (iframe without allow="xr-spatial-tracking") */
    }
    return null;
  }

  private async findProfiles(): Promise<void> {
    try {
      // GET and parse: SPA-style hosts (Vite dev, Pages) answer missing files with index.html and a 200
      const r = await fetch(this.profilesUrl + '/profilesList.json');
      this.profilesBase = r.ok && typeof (await r.json()) === 'object' ? this.profilesUrl : null;
    } catch {
      this.profilesBase = null;
    }
  }

  /**
   * Start a session. Some PC runtimes (SteamVR, Pimax) report immersive-ar as supported but then
   * reject it, so we fall back to VR and to a minimal feature set before giving up.
   */
  async enter(): Promise<void> {
    if (this.session) return;
    if (this.profilesBase === undefined) await this.findProfiles();
    const detected = this.mode ?? (await this.supported());
    if (!detected) throw new Error('WebXR is not available in this browser.');
    // Passthrough first whenever the device offers it; runtimes that claim AR but reject it fall back to VR.
    const modes: XRMode[] = detected === 'immersive-ar' ? ['immersive-ar', 'immersive-vr'] : ['immersive-vr'];
    const featureSets = [['local-floor', 'hand-tracking', 'hit-test', 'layers'], ['local-floor'], []];
    const xr = (navigator as Navigator & { xr: XRSystem }).xr;
    let session: XRSession | null = null;
    let mode: XRMode = modes[0];
    let lastError: unknown = null;
    for (const m of modes) {
      for (const optionalFeatures of featureSets) {
        try {
          session = await xr.requestSession(m, { optionalFeatures });
          mode = m;
          break;
        } catch (err) {
          lastError = err;
          console.warn(`[xr] ${m} with [${optionalFeatures.join(', ')}] failed:`, err);
        }
      }
      if (session) break;
    }
    if (!session) throw lastError instanceof Error ? lastError : new Error('Could not start an XR session.');
    this.mode = mode;
    this.session = session;
    const r = this.renderer;
    const granted = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures;
    this.floorSpace = !granted || granted.includes('local-floor');
    r.xr.setReferenceSpaceType(this.floorSpace ? 'local-floor' : 'local');
    r.xr.setFoveation(1);
    this.createInputs();
    await r.xr.setSession(session);
    r.xr.getReferenceSpace()?.addEventListener('reset', () => this.emit('reset', {}));
    session.addEventListener('end', () => this.onEnd());
    session.addEventListener('inputsourceschange', () => this.refreshHitTests());
    this.emit('start', { session, mode });
  }

  end(): void {
    this.session?.end();
  }

  /** Refresh `head` from this frame's viewer pose. Returns whether a head pose is known. */
  updateHead(frame?: XRFrame): boolean {
    const ref = this.renderer.xr.getReferenceSpace();
    const pose = frame && ref ? frame.getViewerPose(ref) : null;
    if (pose) {
      const { position: p, orientation: o } = pose.transform;
      this.head.position.set(p.x, p.y, p.z);
      this.head.quaternion.set(o.x, o.y, o.z, o.w);
      this.head.valid = true;
    }
    return this.head.valid;
  }

  /** Level forward direction of the head (y = 0, normalised). */
  headForward(target = new THREE.Vector3()): THREE.Vector3 {
    target.set(0, 0, -1).applyQuaternion(this.head.quaternion);
    target.y = 0;
    if (target.lengthSq() < 1e-6) target.set(0, 0, -1);
    return target.normalize();
  }

  private onEnd() {
    this.head.valid = false;
    for (const h of this.hands) {
      h.hitTest?.cancel();
      h.hitTest = null;
    }
    this.session = null;
    this.emit('end', {});
  }

  /** Put the controller / hand objects into the scene that is being rendered. */
  adopt(scene: THREE.Scene): void {
    for (const h of this.hands) scene.add(h.ray, h.grip, h.hand);
  }

  /** Controller and hand objects with their models and pointer lines; listeners are added once. */
  private createInputs() {
    if (this.hands.length) return;
    const r = this.renderer;
    const ctrlFactory = new XRControllerModelFactory();
    // Hand meshes get the same reflections once loaded (only these models, so scene materials keep their look)
    const handFactory = new XRHandModelFactory(null, (model: THREE.Object3D) => {
      const env = this.environment;
      if (env)
        model.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m && 'envMap' in m) {
            m.envMap = env;
            m.needsUpdate = true;
          }
        });
    });
    // Controller/hand models bundled with the site (offline-capable); CDN if this host lacks them.
    if (this.profilesBase) {
      ctrlFactory.setPath(this.profilesBase);
      handFactory.setPath(this.profilesBase + '/generic-hand/');
    }
    for (let i = 0; i < 2; i++) {
      const ray = r.xr.getController(i);
      const grip = r.xr.getControllerGrip(i);
      const hand = r.xr.getHand(i);
      const model = ctrlFactory.createControllerModel(grip);
      if (this.environment) model.setEnvironmentMap(this.environment);
      grip.add(model);
      hand.add(handFactory.createHandModel(hand, 'mesh'));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
      );
      line.scale.z = 1.5;
      ray.add(line);
      const h: XRHostHand = { index: i, ray, grip, hand, line, source: null, hitTest: null };
      ray.addEventListener('connected', (e) => {
        h.source = (e as unknown as { data: XRInputSource }).data;
        line.visible = h.source.targetRayMode === 'tracked-pointer';
        this.refreshHitTests();
      });
      ray.addEventListener('disconnected', () => {
        h.source = null;
        h.hitTest?.cancel();
        h.hitTest = null;
      });
      ray.addEventListener('selectstart', () => this.handler?.onSelectStart(i));
      ray.addEventListener('selectend', () => this.handler?.onSelectEnd(i));
      ray.addEventListener('squeezestart', () => this.handler?.onSqueezeStart(i));
      ray.addEventListener('squeezeend', () => this.handler?.onSqueezeEnd(i));
      this.hands.push(h);
    }
  }

  private async refreshHitTests() {
    const s = this.session;
    if (!s || this.mode !== 'immersive-ar' || !s.requestHitTestSource) return;
    for (const h of this.hands) {
      if (h.source && !h.hitTest) {
        try {
          h.hitTest = (await s.requestHitTestSource({ space: h.source.targetRaySpace })) ?? null;
        } catch {
          h.hitTest = null;
        }
      }
    }
  }

  /** Target ray of a hand in world space. */
  rayOf(i: number, target = new THREE.Ray()): THREE.Ray {
    const ray = this.hands[i].ray;
    ray.updateMatrixWorld();
    target.origin.setFromMatrixPosition(ray.matrixWorld);
    target.direction.set(0, 0, -1).transformDirection(ray.matrixWorld);
    return target;
  }

  /** Haptic pulse on a controller, when it has one. */
  pulse(i: number, intensity: number, ms: number): void {
    const act = (this.hands[i]?.source?.gamepad as (Gamepad & { hapticActuators?: { pulse?: (v: number, ms: number) => unknown }[] }) | undefined)?.hapticActuators?.[0];
    try {
      void act?.pulse?.(intensity, ms);
    } catch {
      /* no haptics */
    }
  }
}
