// The globe: spin it (drag, grab, thumbstick), pick a destination pin, read about it, travel there.
// Desktop: fills the view. XR: a tabletop globe ~0.75 m in front of the user, in the room (passthrough).

import * as THREE from 'three';
import { BaseScene, easeInOut, type Pick, type Source } from '../../app/base-scene';
import type { AppShell } from '../../app/app';
import { cardImage, DESTINATIONS, wiki, type Destination } from '../../data';
import { angleDelta, facingRotation, latLonToXYZ } from '../../geo/coords';
import { InfoCard } from '../../ui/info-card';
import { CanvasPanel } from '../../xr/panel';
import { NameTag } from '../../xr/name-tag';
import { showDecluttered, type TagItem } from '../../xr/declutter';
import { THEME } from '../../theme/theme';
import { CREDITS } from '../../ui/credits';
import { createEarth, createStars } from './globe-mesh';
import { audioButtons, pressAudioButton } from '../../ui/audio-buttons';

export const GLOBE_RADIUS = 0.3;
const PITCH_LIMIT = 1.35;
const IDLE_SPIN_AFTER_S = 6;
/** Desktop camera distance from the globe's centre at the default zoom. */
const DEFAULT_DIST = 1.05;

interface Pin {
  dest: Destination;
  group: THREE.Group;
  head: THREE.Mesh;
  tag: NameTag;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

export class GlobeScene extends BaseScene {
  readonly id = 'globe';
  readonly title = '';
  /** Placement: desktop origin, or in front of the user in XR. +Z faces the viewer. */
  readonly root = new THREE.Group();
  /** Spins the Earth: Euler(pitch, yaw, 0, 'XYZ'). */
  readonly spin = new THREE.Group();
  readonly pins: Pin[] = [];
  readonly card = new InfoCard();
  readonly controls = new CanvasPanel(1700, 240, 0.595);
  private stars = createStars();
  private yaw = -0.9;
  private pitch = 0.5;
  private vel = { yaw: 0, pitch: 0 };
  private anim: { from: { yaw: number; pitch: number }; to: { yaw: number; pitch: number }; t: number; dur: number } | null = null;
  private grab = new Map<Source, THREE.Vector3>();
  private idle = 0;
  private dist = DEFAULT_DIST;
  private hoverIds = new Set<string>();
  private selected: Destination | null = null;
  private earthReady: Promise<void>;
  /** XR: needs placing in front of the head once a pose is known. */
  needsPlacement = false;
  /** Set by the page: travel to a destination. */
  onVisit: (d: Destination) => void = () => {};

  constructor(shell: AppShell) {
    super(shell);
    const base = import.meta.env.BASE_URL;
    this.scene.add(this.root, this.stars);
    this.root.add(this.spin);
    const earth = createEarth(GLOBE_RADIUS, base);
    this.spin.add(earth.group);
    this.earthReady = earth.ready;
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-1, 0.8, 1.2);
    this.root.add(sun, sun.target);
    for (const d of DESTINATIONS) this.addPin(d);
    this.root.add(this.card.panel.mesh, this.controls.mesh);
    this.card.panel.mesh.position.set(GLOBE_RADIUS + 0.36, 0.02, 0.12);
    this.card.panel.mesh.rotation.y = -0.45;
    this.controls.mesh.position.set(0, -GLOBE_RADIUS - 0.11, 0.24);
    this.controls.mesh.rotation.x = -0.55;
    this.card.onAction = (id) => this.action(id);
    this.dom.append(this.card.el);
    this.dom.insertAdjacentHTML('beforeend', `<p class="hint">Drag to spin the globe · click a glowing pin to visit</p>`);
    this.drawControls();
    shell.host.on('reset', () => (this.needsPlacement = true));
    shell.narrator.on('change', () => this.drawControls());
  }

  private addPin(dest: Destination) {
    const available = dest.status === 'available';
    const g = new THREE.Group();
    const n = new THREE.Vector3(...latLonToXYZ(dest.lat, dest.lon)).normalize();
    g.position.copy(n).multiplyScalar(GLOBE_RADIUS);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const h = available ? 0.034 : 0.02;
    const colour = available ? THEME.accent : '#b9c3d1';
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, h, 8), new THREE.MeshBasicMaterial({ color: colour }));
    stalk.position.y = h / 2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(available ? 0.0075 : 0.005, 20, 12), new THREE.MeshBasicMaterial({ color: colour }));
    head.position.y = h;
    if (available) {
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.013, 20, 12),
        new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.25, depthWrite: false }),
      );
      halo.name = 'halo';
      head.add(halo);
    }
    g.add(stalk, head);
    this.spin.add(g);
    const tag = new NameTag({ border: available ? THEME.accent : 'rgba(255,255,255,0.35)', text: THEME.text, bg: 'rgba(7,17,31,0.85)' });
    this.scene.add(tag.sprite);
    this.pins.push({ dest, group: g, head, tag });
  }

  private drawControls() {
    this.controls.set(
      (c) => {
        c.fillStyle = THEME.text;
        c.font = `700 64px ${THEME.font}`;
        c.textAlign = 'left';
        c.textBaseline = 'middle';
        c.fillText('Globe Traveller', 50, 82, 630);
        c.fillStyle = THEME.muted;
        c.font = `400 38px ${THEME.font}`;
        c.fillText('Spin the globe · pick a glowing pin', 50, 162, 630); // condensed rather than under the keys
      },
      [
        { id: 'credits', label: 'Credits', icon: 'credits', x: 700, y: 50, w: 250, h: 140 },
        { id: 'exit', label: 'Exit', icon: 'exit', x: 970, y: 50, w: 200, h: 140 },
        ...audioButtons(this.shell.narrator.state, 1190, 50, 230, 140, 20),
      ],
    );
  }

  /** Show the globe only once its imagery is in (first load). */
  prepare(): Promise<void> {
    return this.earthReady;
  }

  /** The welcome plays on the first globe visit of a browser session; coming back later is quiet. */
  enter(): void {
    super.enter();
    let welcomed = false;
    try {
      welcomed = sessionStorage.getItem('gt:welcomed') === '1';
      sessionStorage.setItem('gt:welcomed', '1');
    } catch {
      /* storage blocked: welcome every time */
    }
    if (welcomed) this.shell.narrator.stop();
    else void this.shell.narrator.play('globe');
  }

  // ── Layout ────────────────────────────────────────────────────────────

  protected layout(): void {
    this.controls.mesh.visible = this.xr;
    if (this.xr) {
      this.needsPlacement = true;
      return;
    }
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.camera.position.set(0, 0, this.dist);
    this.camera.lookAt(0, 0, 0);
  }

  /** Put the globe ~0.75 m in front of the head, a little below eye level, facing the user. */
  private place() {
    const host = this.shell.host;
    if (!host.head.valid) return;
    const f = host.headForward(tmpV);
    this.root.position.copy(host.head.position).addScaledVector(f, 0.75);
    this.root.position.y = host.head.position.y - 0.18;
    this.root.rotation.set(0, Math.atan2(-f.x, -f.z), 0);
    this.needsPlacement = false;
  }

  // ── Input ─────────────────────────────────────────────────────────────

  /** World-space centre and radius of the globe. */
  private sphere(): THREE.Sphere {
    this.root.updateMatrixWorld();
    return new THREE.Sphere(this.root.getWorldPosition(new THREE.Vector3()), GLOBE_RADIUS);
  }

  /** Is a pin on the side facing the viewer? */
  private facing(p: Pin, eye: THREE.Vector3): boolean {
    p.group.getWorldPosition(tmpV);
    tmpV2.copy(tmpV).sub(this.sphere().center).normalize();
    return tmpV2.dot(eye.clone().sub(tmpV).normalize()) > 0.15;
  }

  protected pick(ray: THREE.Ray): Pick | null {
    if (this.xr) {
      for (const panel of [this.card.panel, this.controls]) {
        const h = panel.hit(ray);
        if (h) return { id: h.button ? `btn:${panel === this.controls ? 'controls' : 'card'}:${h.button}` : 'panel', distance: h.distance };
      }
    }
    const eye = this.eye();
    let best: Pick | null = null;
    const reach = this.xr ? 0.02 : 0.019 * this.pinScale;
    for (const p of this.pins) {
      if (!this.facing(p, eye)) continue;
      p.head.getWorldPosition(tmpV);
      const d = ray.distanceSqToPoint(tmpV);
      const tol = reach * (p.dest.status === 'available' ? 1 : 0.7);
      if (d < tol * tol) {
        const dist = ray.origin.distanceTo(tmpV);
        if (!best || dist < best.distance) best = { id: `pin:${p.dest.id}`, distance: dist };
      }
    }
    if (best) return best;
    const hit = ray.intersectSphere(this.sphere(), tmpV);
    if (hit) return { id: 'globe', distance: ray.origin.distanceTo(hit), drag: true };
    return null;
  }

  protected hover(ids: Set<string>): void {
    this.hoverIds = ids;
    for (const panel of [this.card.panel, this.controls]) {
      const key = panel === this.controls ? 'controls' : 'card';
      const id = [...ids].find((x) => x.startsWith(`btn:${key}:`));
      panel.setHover(id ? id.split(':')[2] : null);
    }
  }

  protected select(id: string): void {
    this.idle = 0;
    if (id.startsWith('pin:')) {
      const d = DESTINATIONS.find((x) => `pin:${x.id}` === id);
      if (d) this.focus(d);
    } else if (id.startsWith('btn:')) {
      const [, panel, btn] = id.split(':');
      if (panel === 'card') this.action(btn);
      else if (pressAudioButton(btn, this.shell.narrator)) return;
      else if (btn === 'exit') this.shell.host.end();
      else if (btn === 'credits') this.showCredits();
    }
  }

  private action(id: string) {
    if (id === 'close') {
      this.card.hide();
      this.selected = null;
    } else if (id === 'visit' && this.selected) {
      this.onVisit(this.selected);
    }
  }

  /** Turn a destination to face the viewer and show its card. */
  focus(d: Destination): void {
    this.selected = d;
    const to = facingRotation(d.lat, d.lon);
    // shortest way round; pitch a little lower so the pin sits slightly above centre
    to.yaw = this.yaw + angleDelta(to.yaw, this.yaw);
    to.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, to.pitch - 0.12));
    this.anim = { from: { yaw: this.yaw, pitch: this.pitch }, to, t: 0, dur: 1.1 };
    this.vel = { yaw: 0, pitch: 0 };
    const w = wiki(d.wikipedia);
    const available = d.status === 'available';
    this.card.show({
      title: d.name,
      subtitle: available ? `${d.country} · ${d.pois?.length ?? 0} places to explore` : `${d.country} · coming soon`,
      text: w?.extract || w?.description || '',
      ...cardImage(w),
      source: w ? { label: 'Wikipedia · CC BY-SA 4.0', url: w.url } : undefined,
      actions: available
        ? [
            { id: 'visit', label: `Visit ${d.name}`, icon: 'visit', primary: true },
            { id: 'close', label: 'Close', icon: 'close' },
          ]
        : [
            { id: 'soon', label: 'Coming soon', icon: 'soon', disabled: true },
            { id: 'close', label: 'Close', icon: 'close' },
          ],
    });
  }

  private showCredits() {
    this.selected = null;
    this.card.show({
      title: 'Credits',
      subtitle: 'Built on open data',
      text: CREDITS.map((c) => `${c.what}: ${c.source} (${c.licence}).`).join(' '),
      actions: [{ id: 'close', label: 'Close', icon: 'close' }],
    });
  }

  protected dragStart(source: Source, ray: THREE.Ray): void {
    this.anim = null;
    this.vel = { yaw: 0, pitch: 0 };
    this.grab.set(source, this.grabDir(ray));
  }

  protected dragMove(source: Source, ray: THREE.Ray): void {
    const prev = this.grab.get(source);
    if (!prev) return;
    const d = this.grabDir(ray);
    const dYaw = angleDelta(Math.atan2(d.x, d.z), Math.atan2(prev.x, prev.z));
    const dPitch = -(Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) - Math.asin(THREE.MathUtils.clamp(prev.y, -1, 1)));
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -PITCH_LIMIT, PITCH_LIMIT);
    this.vel = { yaw: dYaw * 60, pitch: dPitch * 60 };
    this.grab.set(source, d);
    this.idle = 0;
  }

  protected dragEnd(source: Source): void {
    this.grab.delete(source);
  }

  /** Direction (root frame) from the globe centre to where the ray grabs it; nearest point when it misses. */
  private grabDir(ray: THREE.Ray): THREE.Vector3 {
    const s = this.sphere();
    const p = ray.intersectSphere(s, new THREE.Vector3()) ?? ray.closestPointToPoint(s.center, new THREE.Vector3());
    const local = this.root.worldToLocal(p);
    return local.normalize();
  }

  protected squeeze(i: number, down: boolean): void {
    if (down) {
      this.shell.host.rayOf(i, this.ray);
      this.dragStart(i, this.ray);
    } else this.dragEnd(i);
  }

  /**
   * Desktop zoom: pins (world size) and labels (screen size) both shrink on screen as you zoom in, so
   * they stay out of the way of the close-up globe; zoomed out they shrink a little but stay legible.
   * k is the eye-to-surface distance relative to the default zoom.
   */
  private get zoomK(): number {
    return this.xr ? 1 : (this.dist - GLOBE_RADIUS) / (DEFAULT_DIST - GLOBE_RADIUS);
  }

  /** World scale of the pins: on screen they appear at k^0.25 of their default size when zoomed in, k^-0.3 out. */
  private get pinScale(): number {
    const k = this.zoomK;
    return k < 1 ? k ** 1.25 : k ** 0.7;
  }

  protected thumb(_i: number, x: number, y: number, dt: number): void {
    this.anim = null;
    this.yaw += x * dt * 1.6;
    this.pitch = THREE.MathUtils.clamp(this.pitch - y * dt * 1.2, -PITCH_LIMIT, PITCH_LIMIT);
    this.idle = 0;
  }

  protected wheel(e: WheelEvent): void {
    this.dist = THREE.MathUtils.clamp(this.dist * Math.exp(e.deltaY * 0.001), 0.48, 2.4);
    this.camera.position.set(0, 0, this.dist);
  }

  protected back(): void {
    this.action('close');
  }

  // ── Frame ─────────────────────────────────────────────────────────────

  protected update(dt: number): void {
    if (this.xr && (this.needsPlacement || !this.root.position.lengthSq())) this.place();
    this.stars.visible = !(this.xr && this.shell.host.mode === 'immersive-ar');
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = easeInOut(a.t);
      this.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * k;
      this.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * k;
      if (a.t >= 1) this.anim = null;
    } else if (!this.grab.size) {
      // inertia, then a slow idle spin
      this.yaw += this.vel.yaw * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.vel.pitch * dt, -PITCH_LIMIT, PITCH_LIMIT);
      const decay = Math.exp(-dt * 3);
      this.vel.yaw *= decay;
      this.vel.pitch *= decay;
      this.idle += dt;
      if (this.idle > IDLE_SPIN_AFTER_S && !this.card.visible) this.yaw += dt * 0.06;
    }
    this.spin.rotation.set(this.pitch, this.yaw, 0, 'XYZ');
    this.spin.updateMatrixWorld();

    const eye = this.eye();
    const t = performance.now() / 1000;
    const tags: TagItem[] = [];
    const pinScale = this.pinScale;
    const labelScale = Math.min(1, this.zoomK ** 0.25);
    for (const p of this.pins) {
      p.group.scale.setScalar(pinScale);
      const id = `pin:${p.dest.id}`;
      const hot = this.hoverIds.has(id) || this.selected === p.dest;
      const available = p.dest.status === 'available';
      p.head.scale.setScalar(hot ? 1.5 : 1);
      const halo = p.head.getObjectByName('halo');
      if (halo) halo.scale.setScalar(1 + 0.35 * Math.sin(t * 3));
      if (this.facing(p, eye) && (available || hot)) {
        const text = available ? p.dest.name : `${p.dest.name} · soon`;
        tags.push({ tag: p.tag, text, anchor: p.head.getWorldPosition(new THREE.Vector3()), angular: (hot ? 0.04 : 0.032) * labelScale, priority: hot });
      } else p.tag.hide();
    }
    // Paris, Edinburgh and London sit close together on a 30 cm globe
    showDecluttered(tags, eye, this.xr ? this.shell.host.head.quaternion : this.camera.quaternion);
    // the card is DOM on desktop; its 3D panel is for XR only
    this.card.panel.mesh.visible = this.xr && this.card.visible;
  }
}
