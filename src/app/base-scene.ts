// Shared scene plumbing: camera, background (passthrough in AR), and one input model for mouse and
// XR controllers/hands. A scene says what a ray hits (pick) and reacts to hover, select and drag;
// the base turns pointer events, XR select/squeeze, thumbsticks and the B/Y button into those calls.

import * as THREE from 'three';
import type { AppShell } from './app';
import type { AppScene } from './scene';
import type { XRInputHandler } from '../xr/xr-host';
import { THEME } from '../theme/theme';

export interface Pick {
  id: string;
  distance: number;
  /** Pressing here starts a drag (e.g. spinning the globe) instead of a click. */
  drag?: boolean;
}

/** 'mouse' or an XR hand index. */
export type Source = 'mouse' | number;

const CLICK_PX = 6;
const BACK_BUTTONS = [5]; // xr-standard: 4 = A/X, 5 = B/Y

export abstract class BaseScene implements AppScene, XRInputHandler {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.01, 200);
  readonly dom = document.createElement('div');
  abstract readonly id: string;
  abstract readonly title: string;

  protected active = false;
  /** Opaque background for desktop and VR; null shows the room in AR passthrough. */
  protected background = new THREE.Color(THEME.bg);
  protected hovered = new Map<Source, string | null>();
  private dragging = new Map<Source, string>();
  private pressed = new Map<Source, string>();
  private down: { x: number; y: number; pick: Pick | null } | null = null;
  private lastButtons = new Map<number, boolean[]>();
  private raycaster = new THREE.Raycaster();
  protected readonly ray = new THREE.Ray();

  constructor(protected shell: AppShell) {
    this.dom.className = 'scene-ui';
  }

  get xr(): boolean {
    return this.shell.host.presenting;
  }

  /** What a ray hits, nearest first. */
  protected abstract pick(ray: THREE.Ray, source: Source): Pick | null;
  /** A click / trigger press-and-release on the same target. */
  protected abstract select(id: string, source: Source): void;
  protected hover(_ids: Set<string>): void {}
  protected dragStart(_source: Source, _ray: THREE.Ray, _pick: Pick): void {}
  protected dragMove(_source: Source, _ray: THREE.Ray): void {}
  protected dragEnd(_source: Source): void {}
  /** Mouse drag on empty space (desktop camera control); dx/dy in pixels. */
  protected emptyDrag(_dx: number, _dy: number, _e: PointerEvent): void {}
  protected wheel(_e: WheelEvent): void {}
  protected thumb(_i: number, _x: number, _y: number, _dt: number): void {}
  protected back(): void {}
  protected squeeze(_i: number, _down: boolean): void {}
  /** Place content for the current mode (desktop, or in front of the head in XR). */
  protected abstract layout(): void;
  /** Per-frame scene update before rendering. */
  protected abstract update(dt: number): void;

  enter(): void {
    this.active = true;
    this.shell.host.handler = this;
    this.layout();
  }

  leave(): void {
    this.active = false;
    if (this.shell.host.handler === this) this.shell.host.handler = null;
    this.hovered.clear();
    this.dragging.clear();
    this.pressed.clear();
    this.hover(new Set());
  }

  xrStart(): void {
    this.layout();
  }

  xrEnd(): void {
    this.layout();
  }

  /** Eye position for sizing labels: the head in XR, the camera on desktop. */
  eye(target = new THREE.Vector3()): THREE.Vector3 {
    return this.xr ? target.copy(this.shell.host.head.position) : target.copy(this.camera.position);
  }

  frame(dt: number): void {
    this.updateBackground();
    if (!this.xr) this.fitCamera();
    else this.pollXR(dt);
    this.update(dt);
    this.shell.renderer.render(this.scene, this.camera);
  }

  private updateBackground() {
    const passthrough = this.xr && this.shell.host.mode === 'immersive-ar' && this.shell.host.passthrough;
    this.scene.background = passthrough ? null : this.background;
  }

  private fitCamera() {
    const c = this.shell.renderer.domElement;
    const aspect = c.clientWidth / Math.max(1, c.clientHeight);
    if (Math.abs(this.camera.aspect - aspect) > 1e-3) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  // ── XR ────────────────────────────────────────────────────────────────

  private pollXR(dt: number) {
    const host = this.shell.host;
    const ids = new Set<string>();
    for (const h of host.hands) {
      if (!h.source) {
        this.hovered.delete(h.index);
        continue;
      }
      host.rayOf(h.index, this.ray);
      if (this.dragging.has(h.index)) this.dragMove(h.index, this.ray);
      const p = this.pick(this.ray, h.index);
      this.hovered.set(h.index, p?.id ?? null);
      if (p) ids.add(p.id);
      h.line.scale.z = p ? Math.max(0.02, p.distance) : 1.5;
      const gp = h.source.gamepad;
      if (gp) {
        const x = gp.axes[2] ?? gp.axes[0] ?? 0;
        const y = gp.axes[3] ?? gp.axes[1] ?? 0;
        if (Math.abs(x) > 0.15 || Math.abs(y) > 0.15) this.thumb(h.index, x, y, dt);
        const prev = this.lastButtons.get(h.index) ?? [];
        const now = gp.buttons.map((b) => b.pressed);
        if (BACK_BUTTONS.some((b) => now[b] && !prev[b])) this.back();
        this.lastButtons.set(h.index, now);
      }
    }
    this.hover(ids);
  }

  onSelectStart(i: number): void {
    // a controller press is a user gesture: lets a waiting voiceover start (the APK enters XR without a click)
    this.shell.narrator.unlock();
    this.shell.host.rayOf(i, this.ray);
    const p = this.pick(this.ray, i);
    if (!p) return;
    if (p.drag) {
      this.dragging.set(i, p.id);
      this.dragStart(i, this.ray, p);
    } else {
      this.pressed.set(i, p.id);
      this.shell.host.pulse(i, 0.3, 30);
    }
  }

  onSelectEnd(i: number): void {
    if (this.dragging.has(i)) {
      this.dragging.delete(i);
      this.dragEnd(i);
      return;
    }
    const id = this.pressed.get(i);
    this.pressed.delete(i);
    this.shell.host.rayOf(i, this.ray);
    if (id && this.pick(this.ray, i)?.id === id) this.select(id, i);
  }

  onSqueezeStart(i: number): void {
    this.shell.narrator.unlock();
    this.squeeze(i, true);
  }

  onSqueezeEnd(i: number): void {
    this.squeeze(i, false);
  }

  // ── Desktop ───────────────────────────────────────────────────────────

  protected rayFromEvent(e: { clientX: number; clientY: number }, target = this.ray): THREE.Ray {
    const r = this.shell.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return target.copy(this.raycaster.ray);
  }

  pointer(e: PointerEvent | WheelEvent): void {
    if (e.type === 'wheel') return this.wheel(e as WheelEvent);
    const pe = e as PointerEvent;
    const canvas = this.shell.renderer.domElement;
    switch (pe.type) {
      case 'pointerdown': {
        if (pe.button !== 0) return;
        const p = this.pick(this.rayFromEvent(pe), 'mouse');
        this.down = { x: pe.clientX, y: pe.clientY, pick: p };
        canvas.setPointerCapture?.(pe.pointerId);
        if (p?.drag) {
          this.dragging.set('mouse', p.id);
          this.dragStart('mouse', this.ray, p);
        }
        break;
      }
      case 'pointermove': {
        if (this.dragging.has('mouse')) {
          this.dragMove('mouse', this.rayFromEvent(pe));
        } else if (this.down && pe.buttons & 1) {
          this.emptyDrag(pe.movementX, pe.movementY, pe);
        }
        const p = this.pick(this.rayFromEvent(pe), 'mouse');
        this.hovered.set('mouse', p?.id ?? null);
        this.hover(p ? new Set([p.id]) : new Set());
        canvas.style.cursor = p && !p.drag ? 'pointer' : p?.drag ? 'grab' : '';
        break;
      }
      case 'pointerup':
      case 'pointercancel': {
        const d = this.down;
        this.down = null;
        if (this.dragging.has('mouse')) {
          this.dragging.delete('mouse');
          this.dragEnd('mouse');
        }
        if (pe.type === 'pointerup' && d && Math.hypot(pe.clientX - d.x, pe.clientY - d.y) < CLICK_PX) {
          const p = this.pick(this.rayFromEvent(pe), 'mouse');
          if (p && !p.drag && p.id === d.pick?.id) this.select(p.id, 'mouse');
        }
        break;
      }
      case 'pointerleave':
        this.hovered.delete('mouse');
        this.hover(new Set());
        break;
    }
  }
}

/** Raycast helper: nearest hit distance against objects (recursive), or null. */
const rc = new THREE.Raycaster();
export function hitDistance(ray: THREE.Ray, objects: THREE.Object3D | THREE.Object3D[]): number | null {
  rc.ray.copy(ray);
  const hits = rc.intersectObjects(Array.isArray(objects) ? objects : [objects], true);
  const h = hits.find((x) => isShown(x.object));
  return h ? h.distance : null;
}

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Ease for animations. */
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
