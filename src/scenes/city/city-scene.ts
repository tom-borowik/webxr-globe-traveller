// A destination as a tabletop map (open aerial imagery or map tiles) with its points of interest as pins.
// Pick a pin to read about the place and jump into its 360° street view.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BaseScene, type Pick, type Source } from '../../app/base-scene';
import type { AppShell } from '../../app/app';
import { cardImage, wiki, type Destination, type POI } from '../../data';
import { bboxProjection, buildMosaic, fitZoom, MAP_PROVIDERS, tileRange, toMosaicUV, type MapProjection, type TileRange } from '../../geo/tiles';
import { InfoCard } from '../../ui/info-card';
import { CanvasPanel } from '../../xr/panel';
import { CompassRose, placeHud, viewYaw } from '../../xr/compass';
import { NameTag } from '../../xr/name-tag';
import { showDecluttered } from '../../xr/declutter';
import { audioButtons, pressAudioButton } from '../../ui/audio-buttons';
import { CATEGORY_COLOURS, THEME } from '../../theme/theme';
import { icon, type IconName } from '../../ui/icons';

const MAP_W = 0.9;
/** The map style switch shows the style it switches to: aerial photos or a street map. */
const styleIcon = (style: string): IconName => (style === 'ign-ortho' ? 'aerial' : 'map');
const PIN_H = 0.07;
const tmpV = new THREE.Vector3();

interface Pin {
  poi: POI;
  group: THREE.Group;
  head: THREE.Mesh;
  tag: NameTag;
}

export class CityScene extends BaseScene {
  readonly id: string;
  readonly title: string;
  readonly root = new THREE.Group();
  readonly map: THREE.Mesh;
  readonly pins: Pin[] = [];
  readonly card = new InfoCard();
  readonly controls = new CanvasPanel(1800, 260, 0.643);
  /** Compass: on the map base's corner in XR (north = the map's top, -Z), in a screen corner on desktop. */
  readonly roseMap = new CompassRose();
  readonly roseHud = new CompassRose(true);
  private orbit: OrbitControls;
  /** Tile range shared by a destination's tile styles (all styles of one destination share a projection). */
  private range: TileRange | null = null;
  private projection: MapProjection | null = null;
  private textures = new Map<string, THREE.Texture>();
  private style: string;
  private mapH = MAP_W;
  private hoverIds = new Set<string>();
  private selected: POI | null = null;
  private styleBtn: HTMLButtonElement;
  needsPlacement = false;
  /**
   * XR: a hand moving the map. The map follows the controller's position and turn (yaw only, so it stays
   * level); the offsets are taken when the grab starts.
   */
  private grab: { hand: number; ctrlPos: THREE.Vector3; ctrlYaw: number; rootPos: THREE.Vector3; rootYaw: number } | null = null;
  onStreet: (poi: POI) => void = () => {};
  onGallery: (poi: POI) => void = () => {};
  onGlobe: () => void = () => {};

  constructor(
    shell: AppShell,
    readonly dest: Destination,
    /** Whether a place has usable street view (open imagery exists, and its source is configured). */
    private streetAvailable: (poi: POI) => boolean = () => true,
  ) {
    super(shell);
    this.id = `city:${dest.id}`;
    this.title = `${dest.name}, ${dest.country}`;
    this.style = this.styles[0];
    this.background = new THREE.Color(THEME.bg2);
    this.scene.add(this.root);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(0.5, 2, 1);
    this.scene.add(sun);

    this.map = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x1b2a3d, toneMapped: false }));
    this.map.rotation.x = -Math.PI / 2;
    this.map.name = 'map';
    const base = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x0d1c31, roughness: 0.8 }));
    base.name = 'map-base';
    this.root.add(this.map, base);

    for (const poi of dest.pois ?? []) this.addPin(poi);
    this.root.add(this.card.panel.mesh, this.controls.mesh, this.roseMap.group);
    this.camera.add(this.roseHud.group);
    this.scene.add(this.camera);
    this.card.onAction = (id) => this.action(id);

    this.orbit = new OrbitControls(this.camera, shell.renderer.domElement);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = 1.35;
    this.orbit.minDistance = 0.25;
    this.orbit.maxDistance = 2.2;
    this.orbit.screenSpacePanning = false;

    this.dom.innerHTML = `
      <div class="scene-bar">
        <button class="btn ghost" data-act="globe">${icon('globe')}<span>Globe</span></button>
        <button class="btn ghost" data-act="style"></button>
      </div>
      <p class="hint">Drag to orbit · scroll to zoom · click a pin to learn about a place</p>`;
    this.dom.append(this.card.el);
    this.styleBtn = this.dom.querySelector('[data-act=style]')!;
    this.dom.querySelector('[data-act=globe]')!.addEventListener('click', () => this.onGlobe());
    this.styleBtn.addEventListener('click', () => void this.toggleStyle());
    this.updateStyleLabel();
    shell.host.on('reset', () => (this.needsPlacement = true));
    shell.narrator.on('change', () => this.drawControls());
  }

  private addPin(poi: POI) {
    const colour = CATEGORY_COLOURS[poi.category] ?? THEME.accent;
    const g = new THREE.Group();
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, PIN_H, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    stalk.position.y = PIN_H / 2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.011, 24, 14), new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.45, roughness: 0.4 }));
    head.position.y = PIN_H;
    const foot = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.009, 24), new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide }));
    foot.rotation.x = -Math.PI / 2;
    foot.position.y = 0.0015;
    g.add(stalk, head, foot);
    this.root.add(g);
    const tag = new NameTag({ border: colour, text: THEME.text, bg: 'rgba(7,17,31,0.85)' });
    this.scene.add(tag.sprite);
    this.pins.push({ poi, group: g, head, tag });
  }

  private updateStyleLabel() {
    const other = this.otherStyle();
    this.styleBtn.hidden = !other;
    if (other) this.styleBtn.innerHTML = `${icon(styleIcon(other))}<span>Show ${MAP_PROVIDERS[other].label.toLowerCase()}</span>`;
    this.drawControls();
  }

  private drawControls() {
    const other = this.otherStyle();
    this.controls.set(
      (c) => {
        c.textAlign = 'left';
        c.textBaseline = 'middle';
        c.fillStyle = THEME.text;
        c.font = `700 60px ${THEME.font}`;
        c.fillText(this.dest.name, 50, 92, 510);
        c.fillStyle = THEME.muted;
        c.font = `400 32px ${THEME.font}`;
        c.fillText(MAP_PROVIDERS[this.style].attribution, 50, 160, 510);
        c.fillStyle = THEME.accent;
        c.font = `500 30px ${THEME.font}`;
        c.fillText('Grip or drag the map to move it', 50, 215, 510);
      },
      [
        { id: 'globe', label: 'Globe', icon: 'globe', x: 590, y: 60, w: 280, h: 140 },
        ...(other ? [{ id: 'style', label: MAP_PROVIDERS[other].label, icon: styleIcon(other), x: 890, y: 60, w: 280, h: 140 }] : []),
        ...audioButtons(this.shell.narrator.state, 1190, 60, 270, 140, 20),
      ],
    );
  }

  // ── Loading ───────────────────────────────────────────────────────────

  async prepare(): Promise<void> {
    if (this.textures.has(this.style)) return;
    await this.loadStyle(this.style);
  }

  private async loadStyle(style: string) {
    const cfg = this.dest.map;
    if (!cfg) throw new Error(`${this.dest.name} has no map`);
    const provider = MAP_PROVIDERS[style];
    if (!provider) throw new Error(`unknown map style ${style}`);
    let tex: THREE.Texture;
    if (provider.kind === 'baked') {
      // pre-rendered image + its exact bounds (scripts/data/bake-map.mjs)
      const base = `${import.meta.env.BASE_URL}maps/${this.dest.id}-${provider.style}`;
      const meta = (await fetch(`${base}.json`).then((r) => {
        if (!r.ok) throw new Error(`map ${r.status}`);
        return r.json();
      })) as { bbox: [number, number, number, number]; width: number; height: number };
      tex = await new THREE.TextureLoader().loadAsync(`${base}.jpg`);
      this.setProjection(bboxProjection(meta.bbox), meta.height / meta.width);
    } else {
      const maxPx = Math.min(4096, this.shell.renderer.capabilities.maxTextureSize);
      if (!this.range) this.range = tileRange(cfg.bbox, fitZoom(cfg.bbox, cfg.zoom, maxPx));
      const r = this.range;
      this.setProjection((lat, lon) => toMosaicUV(r, lat, lon), r.ny / r.nx);
      tex = new THREE.CanvasTexture(await buildMosaic(provider, r));
    }
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.shell.renderer.capabilities.getMaxAnisotropy();
    this.textures.set(style, tex);
    this.applyStyle(style);
  }

  private applyStyle(style: string) {
    this.style = style;
    const m = this.map.material as THREE.MeshBasicMaterial;
    m.map = this.textures.get(style) ?? null;
    m.color.set(0xffffff);
    m.needsUpdate = true;
    this.updateStyleLabel();
  }

  private get styles(): string[] {
    return this.dest.map?.styles?.length ? this.dest.map.styles : ['osm-liberty'];
  }

  /** The style the switch goes to next, or null when the destination has only one. */
  private otherStyle(): string | null {
    const s = this.styles;
    return s.length > 1 ? s[(s.indexOf(this.style) + 1) % s.length] : null;
  }

  private async toggleStyle() {
    const next = this.otherStyle();
    if (!next) return;
    if (this.textures.has(next)) return this.applyStyle(next);
    this.shell.hud.busy(true);
    try {
      await this.loadStyle(next);
    } catch (err) {
      this.shell.hud.toast(`Could not load the map: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.shell.hud.busy(false);
    }
  }

  /** First map loaded: fix where places fall on it and the table's shape. */
  private setProjection(project: MapProjection, aspect: number) {
    if (this.projection) return;
    this.projection = project;
    this.mapH = MAP_W * aspect;
    this.fitGeometry();
  }

  /** Size the map, base and pins once the projection (and so the aspect) is known. */
  private fitGeometry() {
    const project = this.projection!;
    this.map.scale.set(MAP_W, this.mapH, 1);
    const base = this.root.getObjectByName('map-base')!;
    base.scale.set(MAP_W + 0.02, 0.02, this.mapH + 0.02);
    base.position.y = -0.0105;
    for (const p of this.pins) {
      const [u, v] = project(p.poi.lat, p.poi.lon);
      p.group.position.set((u - 0.5) * MAP_W, 0, (v - 0.5) * this.mapH);
    }
    this.card.panel.mesh.position.set(MAP_W / 2 + 0.36, 0.3, -0.05);
    this.card.panel.mesh.rotation.set(0, -0.55, 0);
    this.controls.mesh.position.set(0, 0.03, this.mapH / 2 + 0.12);
    this.controls.mesh.rotation.set(-1.0, 0, 0);
    // beside the map's bottom-left corner, level with it
    const r = 0.055;
    this.roseMap.group.position.set(-MAP_W / 2 - r - 0.02, 0.001, this.mapH / 2 - r);
    this.roseMap.group.scale.setScalar(r / 1.55);
  }

  // ── Layout ────────────────────────────────────────────────────────────

  protected layout(): void {
    this.controls.mesh.visible = this.xr;
    this.orbit.enabled = this.active && !this.xr;
    if (this.xr) {
      this.needsPlacement = true;
      return;
    }
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.camera.position.set(0, 0.62, 0.62);
    this.orbit.target.set(0, 0, 0.02);
    this.orbit.update();
  }

  /** Map at table height, ~0.65 m in front of the head, north away from the user. */
  private place() {
    const host = this.shell.host;
    if (!host.head.valid) return;
    const f = host.headForward(tmpV);
    this.root.position.copy(host.head.position).addScaledVector(f, 0.62);
    this.root.position.y = host.floorSpace ? Math.max(0.55, host.head.position.y - 0.55) : host.head.position.y - 0.55;
    this.root.rotation.set(0, Math.atan2(-f.x, -f.z), 0);
    this.needsPlacement = false;
    this.grab = null;
  }

  enter(): void {
    super.enter();
    this.orbit.enabled = !this.xr;
    // the roses swing onto north on arrival, like a settling needle
    this.roseMap.kick(140);
    this.roseHud.kick(140);
    // the city intro plays on arrival, not when coming back from one of its street views
    if (this.shell.previous?.id !== 'street') void this.shell.narrator.play(`city:${this.dest.id}`);
  }

  /** Voiceover clip id of a place. */
  private clipOf(poi: POI): string {
    return `poi:${this.dest.id}/${poi.id}`;
  }

  leave(): void {
    super.leave();
    this.grab = null;
    this.orbit.enabled = false;
  }

  // ── Input ─────────────────────────────────────────────────────────────

  protected pick(ray: THREE.Ray): Pick | null {
    if (this.xr) {
      for (const [key, panel] of [['card', this.card.panel], ['controls', this.controls]] as const) {
        const h = panel.hit(ray);
        if (h) return { id: h.button ? `btn:${key}:${h.button}` : 'panel', distance: h.distance };
      }
    }
    let best: Pick | null = null;
    const tol = this.xr ? 0.022 : 0.02;
    for (const p of this.pins) {
      p.head.getWorldPosition(tmpV);
      if (ray.distanceSqToPoint(tmpV) < tol * tol) {
        const d = ray.origin.distanceTo(tmpV);
        if (!best || d < best.distance) best = { id: `pin:${p.poi.id}`, distance: d };
      }
    }
    if (best) return best;
    if (this.xr) {
      // the map itself: stops the pointer line on the table
      this.map.updateMatrixWorld();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), this.map.getWorldPosition(tmpV));
      const hit = ray.intersectPlane(plane, new THREE.Vector3());
      if (hit) {
        const local = this.root.worldToLocal(hit.clone());
        if (Math.abs(local.x) <= MAP_W / 2 && Math.abs(local.z) <= this.mapH / 2) return { id: 'map', distance: ray.origin.distanceTo(hit), drag: true };
      }
    }
    return null;
  }

  // ── Moving the map (XR) ───────────────────────────────────────────────

  /** Trigger-drag on the map's empty surface moves it, like gripping. */
  protected dragStart(source: Source): void {
    if (typeof source === 'number') this.startGrab(source);
  }

  protected dragEnd(source: Source): void {
    if (this.grab?.hand === source) this.grab = null;
  }

  /** Grip anywhere moves the map. */
  protected squeeze(i: number, down: boolean): void {
    if (down) this.startGrab(i);
    else if (this.grab?.hand === i) this.grab = null;
  }

  private startGrab(i: number) {
    const c = this.controllerPose(i);
    this.grab = { hand: i, ctrlPos: c.pos, ctrlYaw: c.yaw, rootPos: this.root.position.clone(), rootYaw: this.root.rotation.y };
    this.shell.host.pulse(i, 0.4, 40);
  }

  /** Controller position and heading (yaw about +Y) in world space. */
  private controllerPose(i: number): { pos: THREE.Vector3; yaw: number } {
    const ray = this.shell.host.hands[i].ray;
    ray.updateMatrixWorld();
    const pos = new THREE.Vector3().setFromMatrixPosition(ray.matrixWorld);
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(ray.matrixWorld);
    // pointing straight down has no heading: fall back to the controller's up axis
    if (Math.hypot(fwd.x, fwd.z) < 0.2) fwd.set(0, 1, 0).transformDirection(ray.matrixWorld);
    return { pos, yaw: Math.atan2(-fwd.x, -fwd.z) };
  }

  private updateGrab() {
    const g = this.grab;
    if (!g) return;
    if (!this.shell.host.hands[g.hand]?.source) {
      this.grab = null;
      return;
    }
    const c = this.controllerPose(g.hand);
    const dYaw = c.yaw - g.ctrlYaw;
    // rotate the map's offset from the hand by the hand's turn, then follow the hand
    const offset = g.rootPos.clone().sub(g.ctrlPos).applyAxisAngle(THREE.Object3D.DEFAULT_UP, dYaw);
    this.root.position.copy(c.pos).add(offset);
    this.root.rotation.set(0, g.rootYaw + dYaw, 0);
  }

  protected hover(ids: Set<string>): void {
    this.hoverIds = ids;
    for (const [key, panel] of [['card', this.card.panel], ['controls', this.controls]] as const) {
      const id = [...ids].find((x) => x.startsWith(`btn:${key}:`));
      panel.setHover(id ? id.split(':')[2] : null);
    }
  }

  protected select(id: string): void {
    if (id.startsWith('pin:')) {
      const p = this.pins.find((x) => `pin:${x.poi.id}` === id);
      if (p) this.showPoi(p.poi);
    } else if (id.startsWith('btn:')) {
      const [, panel, btn] = id.split(':');
      if (panel === 'card') this.action(btn);
      else if (pressAudioButton(btn, this.shell.narrator)) return;
      else if (btn === 'globe') this.onGlobe();
      else if (btn === 'style') void this.toggleStyle();
    }
  }

  showPoi(poi: POI): void {
    this.selected = poi;
    void this.shell.narrator.play(this.clipOf(poi));
    const w = wiki(poi.wikipedia);
    this.card.show({
      title: poi.name,
      subtitle: `${poi.category} · ${this.dest.name}`,
      text: w?.extract || w?.description || '',
      ...cardImage(w),
      source: w ? { label: 'Wikipedia · CC BY-SA 4.0', url: w.url } : undefined,
      actions: [
        this.streetAvailable(poi)
          ? { id: 'street', label: 'Street view 360°', icon: 'street', primary: true }
          : poi.gallery
            ? { id: 'gallery', label: '3D photo gallery', icon: 'gallery', primary: true }
            : { id: 'street', label: poi.streetView === false ? 'No 360° imagery here yet' : 'Street view unavailable', icon: 'noStreet', disabled: true },
        { id: 'close', label: 'Close', icon: 'close' },
      ],
    });
  }

  private action(id: string) {
    if (id === 'close') {
      // closing the card means "not this one": its narration stops too
      if (this.selected && this.shell.narrator.state.clip === this.clipOf(this.selected)) this.shell.narrator.stop();
      this.card.hide();
      this.selected = null;
    } else if (id === 'street' && this.selected) {
      this.onStreet(this.selected);
    } else if (id === 'gallery' && this.selected) {
      this.onGallery(this.selected);
    }
  }

  protected back(): void {
    if (this.card.visible) this.action('close');
    else this.onGlobe();
  }

  // ── Frame ─────────────────────────────────────────────────────────────

  protected update(dt: number): void {
    if (this.xr && this.needsPlacement) this.place();
    if (this.xr) this.updateGrab();
    if (!this.xr) this.orbit.update();
    this.roseMap.update(dt);
    // XR: the rose on the base; desktop: the screen-corner one (the base's corner is often off screen)
    this.roseMap.visible = this.xr;
    this.roseHud.visible = !this.xr;
    if (!this.xr) {
      // map north is world north on desktop (the root isn't turned there)
      placeHud(this.roseHud, this.camera, this.shell.renderer.domElement, 78, 90);
      this.roseHud.setNorth(0, viewYaw(this.camera.quaternion));
      this.roseHud.update(dt);
    }
    this.card.panel.mesh.visible = this.xr && this.card.visible;
    const eye = this.eye();
    const tags = this.pins.map((p) => {
      const hot = this.hoverIds.has(`pin:${p.poi.id}`) || this.selected === p.poi;
      p.head.scale.setScalar(hot ? 1.4 : 1);
      p.tag.sprite.renderOrder = hot ? 31 : 30;
      const anchor = p.head.getWorldPosition(new THREE.Vector3());
      anchor.y += 0.014;
      return { tag: p.tag, text: p.poi.name, anchor, angular: hot ? 0.034 : 0.026, priority: hot };
    });
    // labels lift clear of each other as seen from where the user is (crowded old towns, any viewing side)
    showDecluttered(tags, eye, this.xr ? this.shell.host.head.quaternion : this.camera.quaternion);
  }
}
