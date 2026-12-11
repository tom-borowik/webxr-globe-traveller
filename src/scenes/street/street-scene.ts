// Immersive 360° street view. The picture is mapped inside a large sphere that stays centred on the head,
// so in XR the student looks all around with head tracking (no parallax: it is a photo). Floor markers
// hop to neighbouring pictures; a floating label points at the place being visited.
//
// Desktop: drag to look, scroll to zoom. XR: look around; thumbstick snap-turns; B/Y or "Map" goes back.

import * as THREE from 'three';
import { BaseScene, type Pick, type Source } from '../../app/base-scene';
import type { AppShell } from '../../app/app';
import type { Destination, POI } from '../../data';
import { bearing, haversine } from '../../geo/coords';
import type { PanoMeta, StreetImageryProvider } from '../../imagery/provider';
import { CanvasPanel, wrapText } from '../../xr/panel';
import { NameTag } from '../../xr/name-tag';
import { CompassRose, placeHud, viewYaw } from '../../xr/compass';
import { DEBUG } from '../../app/debug';
import { StreetDebug } from './street-debug';
import { THEME } from '../../theme/theme';
import { disposeTexture, formatProgress, loadPanoTexture, type LoadProgress } from './pano-texture';
import { audioButtons, pressAudioButton } from '../../ui/audio-buttons';
import { icon } from '../../ui/icons';
import { dirHeading, headingDir, rotationFacing, rotationKeepingNorth, spreadNeighbours, worldHeadingOf } from './orientation';

const SPHERE_R = 50;
const EYE_DESKTOP = 1.6;
const HOP_DIST = 2.6;
const HD_MAX = 6144;
const SNAP_DEG = 30;
/** Closer than this, the bearing to a POI says little: use its `facing`. */
const NEAR_M = 25;
const tmpV = new THREE.Vector3();

interface Hotspot {
  meta: PanoMeta;
  bearing: number;
  distance: number;
  group: THREE.Group;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class StreetScene extends BaseScene {
  readonly id = 'street';
  title = '';
  /** Follows the head horizontally; its rotation is the snap-turn. */
  readonly content = new THREE.Group();
  readonly sphere: THREE.Mesh;
  readonly hotspotGroup = new THREE.Group();
  readonly panel = new CanvasPanel(1700, 330, 0.654);
  /** Compass: in a screen corner on desktop, beside the panel in XR. */
  readonly roseHud = new CompassRose(true);
  readonly roseXR = new CompassRose(true);
  hotspots: Hotspot[] = [];
  dest: Destination | null = null;
  provider!: StreetImageryProvider;
  poi: POI | null = null;
  pano: PanoMeta | null = null;
  /** Sphere rotation, degrees. */
  rotation = 0;
  hdLoaded = false;
  private pending: { meta: PanoMeta; tex: THREE.Texture } | null = null;
  readonly poiTag = new NameTag({ border: THEME.accent, text: THEME.text, bg: 'rgba(7,17,31,0.85)' });
  private hopTag = new NameTag({ border: THEME.teal, text: THEME.text, bg: 'rgba(7,17,31,0.85)' });
  private look = { yaw: 0, pitch: 0 };
  private snapArmed = new Map<number, boolean>();
  private hoverIds = new Set<string>();
  private loadToken = 0;
  private hdAbort: AbortController | null = null;
  private panelYaw: number | null = null;
  private floorY = 0;
  private statusText = '';
  private lastProgress = 0;
  private ui: { title: HTMLElement; credit: HTMLElement; status: HTMLElement };
  onBack: () => void = () => {};
  /** Curating panel (`?debug`, desktop only). */
  readonly debug: StreetDebug | null = DEBUG ? new StreetDebug(this) : null;

  constructor(
    shell: AppShell,
    /** Street imagery source for a destination (Panoramax in France, Mapillary elsewhere). */
    private providerFor: (d: Destination, poi?: POI) => StreetImageryProvider,
  ) {
    super(shell);
    this.background = new THREE.Color(0x000000);
    const geo = new THREE.SphereGeometry(SPHERE_R, 96, 48);
    geo.scale(-1, 1, 1);
    this.sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x222222, toneMapped: false, depthWrite: false }));
    this.sphere.renderOrder = -1;
    this.sphere.name = 'pano-sphere';
    this.content.add(this.sphere, this.hotspotGroup);
    this.scene.add(this.content, this.panel.mesh, this.poiTag.sprite, this.hopTag.sprite);
    // camera children (the corner compass) only render when the camera is in the scene
    this.camera.add(this.roseHud.group);
    this.scene.add(this.camera, this.roseXR.group);
    this.camera.near = 0.05;
    this.camera.far = SPHERE_R * 3;
    this.camera.rotation.order = 'YXZ';
    this.dom.innerHTML = `
      <div class="street-bar">
        <button class="btn ghost" data-act="back">${icon('map')}<span>Map</span></button>
        <div class="street-meta"><strong class="street-title"></strong><span class="street-credit"></span></div>
        <span class="street-status"></span>
      </div>
      <p class="hint">Drag to look around · scroll to zoom · click a floor marker to walk</p>`;
    this.ui = {
      title: this.dom.querySelector('.street-title')!,
      credit: this.dom.querySelector('.street-credit')!,
      status: this.dom.querySelector('.street-status')!,
    };
    this.dom.querySelector('[data-act=back]')!.addEventListener('click', () => this.onBack());
    if (this.debug) this.dom.append(this.debug.el);
    shell.narrator.on('change', () => this.active && this.drawPanel());
  }

  /** Choose the place to show: pass it as shell.go('street', { force: true, before }) so it waits for any switch in progress. */
  open(dest: Destination, poi: POI): void {
    this.dest = dest;
    this.provider = this.providerFor(dest, poi);
    this.poi = poi;
    this.title = `${poi.name} · ${dest.name}`;
  }

  // ── Loading ───────────────────────────────────────────────────────────

  /** Find the picture and load its preview before the switch, so the fade reveals the street. */
  async prepare(): Promise<void> {
    const poi = this.poi;
    if (!poi) throw new Error('No place chosen');
    if (!this.provider.available) throw new Error(`Street view for ${poi.name} isn't set up yet (${this.provider.name} needs an access token)`);
    let meta: PanoMeta | null = null;
    if (poi.pano) meta = await this.provider.get(poi.pano).catch(() => null);
    if (!meta) {
      const v = poi.viewpoint ?? poi;
      [meta] = await this.provider.findNear(v.lat, v.lon, 120);
    }
    if (!meta) throw new Error(`No 360° street view near ${poi.name} yet`);
    // a curated heading for pictures whose source has none (Commons) or a wrong one
    if (poi.panoHeading !== undefined && meta.id === poi.pano) meta = { ...meta, heading: poi.panoHeading, headingKnown: true };
    const tex = await loadPanoTexture(meta.urls.preview, this.maxTex());
    disposeTexture(this.pending?.tex);
    this.pending = { meta, tex };
  }

  private maxTex() {
    return Math.min(HD_MAX, this.shell.renderer.capabilities.maxTextureSize);
  }

  enter(): void {
    super.enter();
    // the place's voiceover: continues the clip its card started, or starts it (direct links)
    if (this.dest && this.poi) void this.shell.narrator.ensure(`poi:${this.dest.id}/${this.poi.id}`);
    if (this.pending && this.poi) {
      const { meta, tex } = this.pending;
      this.pending = null;
      this.look = { yaw: 0, pitch: 0 };
      this.content.rotation.y = 0;
      // Face the place being visited (or its curated direction), where the user looks now.
      const hw = this.xr ? dirHeading(...this.headDir()) : 0;
      this.show(meta, tex, rotationFacing(this.entryBearing(meta), meta.heading, hw));
    }
  }

  /** Direction to face on arrival: the curated view (`facing` on the curated picture), else toward the place. */
  private entryBearing(m: PanoMeta): number {
    const poi = this.poi!;
    return m.id === poi.pano && poi.facing !== undefined ? poi.facing : this.poiBearing(m);
  }

  /** Compass bearing from a picture to the place; the POI's own `facing` when standing on it. */
  private poiBearing(m: PanoMeta): number {
    const poi = this.poi!;
    const near = haversine(m.lat, m.lon, poi.lat, poi.lon) < NEAR_M;
    return near && poi.facing !== undefined ? poi.facing : bearing(m.lat, m.lon, poi.lat, poi.lon);
  }

  private headDir(): [number, number] {
    const f = this.shell.host.headForward(tmpV);
    // content may be snap-turned: express the head direction in its frame
    const a = -this.content.rotation.y;
    return [f.x * Math.cos(a) + f.z * Math.sin(a), -f.x * Math.sin(a) + f.z * Math.cos(a)];
  }

  /** Put a picture on the sphere at rotation R, then fetch its full resolution and neighbours. */
  private show(meta: PanoMeta, tex: THREE.Texture, R: number) {
    const token = ++this.loadToken;
    const mat = this.sphere.material as THREE.MeshBasicMaterial;
    const old = mat.map;
    mat.map = tex;
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
    if (old !== tex) disposeTexture(old);
    this.pano = meta;
    this.rotation = R;
    this.sphere.rotation.y = THREE.MathUtils.degToRad(R);
    this.hdLoaded = false;
    this.updateInfo();
    this.clearHotspots();
    void this.loadNeighbours(meta, token);
    void this.loadHD(meta, token);
  }

  private async loadHD(meta: PanoMeta, token: number) {
    this.hdAbort?.abort();
    if (!meta.urls.full || meta.urls.full === meta.urls.preview || meta.width <= 2048) return;
    const ctrl = new AbortController();
    this.hdAbort = ctrl;
    this.setStatus('Loading full resolution…');
    try {
      const tex = await loadPanoTexture(meta.urls.full, this.maxTex(), {
        signal: ctrl.signal,
        size: [meta.width, meta.height],
        onProgress: (p) => token === this.loadToken && this.progressStatus('Full resolution', p),
      });
      if (token !== this.loadToken) return disposeTexture(tex);
      // upload now rather than on first draw of the frame that shows it
      this.shell.renderer.initTexture(tex);
      const mat = this.sphere.material as THREE.MeshBasicMaterial;
      disposeTexture(mat.map);
      mat.map = tex;
      mat.needsUpdate = true;
      this.hdLoaded = true;
      this.setStatus('Full resolution loaded');
      window.setTimeout(() => token === this.loadToken && this.statusText === 'Full resolution loaded' && this.setStatus(''), 2500);
    } catch (err) {
      if (token === this.loadToken && (err as Error).name !== 'AbortError') this.setStatus('Full resolution unavailable');
    }
  }

  private async loadNeighbours(meta: PanoMeta, token: number) {
    let near: PanoMeta[] = [];
    try {
      near = await this.provider.findNear(meta.lat, meta.lon, 40);
    } catch {
      return;
    }
    if (token !== this.loadToken) return;
    const items = near
      .filter((m) => m.id !== meta.id)
      .map((m) => ({ meta: m, bearing: bearing(meta.lat, meta.lon, m.lat, m.lon), distance: haversine(meta.lat, meta.lon, m.lat, m.lon) }));
    for (const it of spreadNeighbours(items)) this.addHotspot(it);
  }

  private clearHotspots() {
    for (const h of this.hotspots) {
      h.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.hotspotGroup.remove(h.group);
    }
    this.hotspots = [];
  }

  private addHotspot(it: { meta: PanoMeta; bearing: number; distance: number }) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.27, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false, toneMapped: false }),
    );
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 48),
      new THREE.MeshBasicMaterial({ color: THEME.teal, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthTest: false, toneMapped: false }),
    );
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.11);
    arrowShape.lineTo(0.09, -0.04);
    arrowShape.lineTo(0, 0.0);
    arrowShape.lineTo(-0.09, -0.04);
    arrowShape.closePath();
    const arrow = new THREE.Mesh(
      new THREE.ShapeGeometry(arrowShape),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, toneMapped: false }),
    );
    for (const m of [ring, disc, arrow]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 5;
    }
    g.add(disc, ring, arrow);
    this.hotspotGroup.add(g);
    this.hotspots.push({ ...it, group: g });
    this.placeHotspot(this.hotspots[this.hotspots.length - 1]);
  }

  private placeHotspot(h: Hotspot) {
    if (!this.pano) return;
    const wh = worldHeadingOf(h.bearing, this.pano.heading, this.rotation);
    const [x, z] = headingDir(wh);
    h.group.position.set(x * HOP_DIST, this.floorY + 0.01, z * HOP_DIST);
    // arrow points away from the user (local +Y of the shape becomes -Z after the -90° tilt)
    h.group.rotation.y = -THREE.MathUtils.degToRad(wh);
  }

  /**
   * Compass bearing at the centre of the desktop view (debug: becomes a POI's `facing`), or null.
   * Inverse of worldHeadingOf: the view looks along world heading -yaw.
   */
  viewCompass(): number | null {
    if (!this.pano) return null;
    const wh = -THREE.MathUtils.radToDeg(this.look.yaw) + THREE.MathUtils.radToDeg(this.content.rotation.y);
    return THREE.MathUtils.euclideanModulo(wh - 270 + this.rotation + this.pano.heading, 360);
  }

  /** Debug: show another picture of this place in place of the current one, facing the place. */
  async showAlternative(meta: PanoMeta): Promise<void> {
    const poi = this.poi;
    if (!poi) return;
    if (poi.panoHeading !== undefined && meta.id === poi.pano) meta = { ...meta, heading: poi.panoHeading, headingKnown: true };
    const token = ++this.loadToken;
    this.setStatus('Loading…');
    try {
      const tex = await loadPanoTexture(meta.urls.preview, this.maxTex(), {
        onProgress: (p) => token === this.loadToken && this.progressStatus('Loading', p),
      });
      if (token !== this.loadToken) return disposeTexture(tex);
      const hw = THREE.MathUtils.euclideanModulo(-THREE.MathUtils.radToDeg(this.look.yaw), 360);
      this.show(meta, tex, rotationFacing(this.entryBearing(meta), meta.heading, hw));
    } catch {
      if (token === this.loadToken) this.setStatus('Could not load that picture');
    }
  }

  /** Walk to a neighbouring picture, keeping north where it was. */
  async hop(meta: PanoMeta): Promise<void> {
    const from = this.pano;
    if (!from) return;
    // no orientation on the next picture: assume it faces like this one (pictures in a sequence usually do)
    if (meta.headingKnown === false) meta = { ...meta, heading: from.heading };
    const token = ++this.loadToken;
    this.setStatus('Loading…');
    try {
      const tex = await loadPanoTexture(meta.urls.preview, this.maxTex(), {
        onProgress: (p) => token === this.loadToken && this.progressStatus('Loading', p),
      });
      if (token !== this.loadToken) return disposeTexture(tex);
      this.show(meta, tex, rotationKeepingNorth(this.rotation, from.heading, meta.heading));
    } catch {
      if (token === this.loadToken) this.setStatus('Could not load that picture');
    }
  }

  // ── UI ────────────────────────────────────────────────────────────────

  private credit(m: PanoMeta): string {
    const date = m.capturedAt ? new Date(m.capturedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short' }) : '';
    return `© ${m.author} · ${m.licence} · ${this.provider.name}${date ? ` · ${date}` : ''}`;
  }

  private updateInfo() {
    const m = this.pano;
    if (!m || !this.poi) return;
    this.ui.title.textContent = this.title;
    this.ui.credit.innerHTML = `<a href="${esc(m.pageUrl)}" target="_blank" rel="noopener">${esc(this.credit(m))}${icon('external', 12)}</a>`;
    this.drawPanel();
    this.debug?.refresh();
  }

  /**
   * Download progress in the status line. The XR panel is a canvas texture, so it is redrawn at most
   * ~6 times a second; phase changes always show.
   */
  private progressStatus(label: string, p: LoadProgress) {
    const now = performance.now();
    if (p.phase === 'downloading' && now - this.lastProgress < 160 && p.loaded !== p.total) return;
    this.lastProgress = now;
    this.setStatus(p.phase === 'decoding' ? `${label}: preparing…` : `${label}: ${formatProgress(p)}`);
  }

  private setStatus(s: string) {
    this.statusText = s;
    this.ui.status.textContent = s;
    this.drawPanel();
  }

  private drawPanel() {
    const m = this.pano;
    this.panel.set(
      (c) => {
        c.textAlign = 'left';
        c.textBaseline = 'alphabetic';
        c.fillStyle = THEME.text;
        c.font = `700 58px ${THEME.font}`;
        c.fillText(this.poi?.name ?? '', 50, 100, 740);
        c.fillStyle = THEME.muted;
        c.font = `400 30px ${THEME.font}`;
        if (m) wrapText(c, this.credit(m), 50, 160, 740, 40, 2);
        c.fillStyle = THEME.accent;
        c.font = `500 30px ${THEME.font}`;
        c.fillText(this.statusText || 'Look around · point at a floor marker to walk', 50, 280, 740);
      },
      [{ id: 'back', label: 'Map', icon: 'map', x: 820, y: 80, w: 280, h: 170 }, ...audioButtons(this.shell.narrator.state, 1120, 80, 270, 170, 20)],
    );
  }

  // ── Layout ────────────────────────────────────────────────────────────

  protected layout(): void {
    this.panel.mesh.visible = this.xr;
    this.panelYaw = null;
    const host = this.shell.host;
    this.floorY = this.xr ? (host.floorSpace ? 0 : (host.head.valid ? host.head.position.y : 0) - 1.5) : 0;
    if (!this.xr) {
      this.camera.position.set(0, EYE_DESKTOP, 0);
      this.camera.fov = 75;
      this.camera.updateProjectionMatrix();
    }
    for (const h of this.hotspots) this.placeHotspot(h);
  }

  // ── Input ─────────────────────────────────────────────────────────────

  protected pick(ray: THREE.Ray): Pick | null {
    if (this.xr) {
      const h = this.panel.hit(ray);
      if (h) return { id: h.button ? `btn:${h.button}` : 'panel', distance: h.distance };
    }
    // floor markers: where the ray meets the floor
    if (ray.direction.y < -0.02 && this.hotspots.length) {
      const t = (this.floorY - ray.origin.y) / ray.direction.y;
      const p = ray.at(t, new THREE.Vector3());
      let best: Hotspot | null = null;
      let bestD = 0.45;
      for (const h of this.hotspots) {
        h.group.getWorldPosition(tmpV);
        const d = Math.hypot(tmpV.x - p.x, tmpV.z - p.z);
        if (d < bestD) {
          bestD = d;
          best = h;
        }
      }
      if (best) return { id: `hop:${best.meta.id}`, distance: t };
    }
    return null;
  }

  protected hover(ids: Set<string>): void {
    this.hoverIds = ids;
    const b = [...ids].find((x) => x.startsWith('btn:'));
    this.panel.setHover(b ? b.slice(4) : null);
  }

  protected select(id: string, _source: Source): void {
    if (id === 'btn:back') this.onBack();
    else if (id.startsWith('btn:') && pressAudioButton(id.slice(4), this.shell.narrator)) return;
    else if (id.startsWith('hop:')) {
      const h = this.hotspots.find((x) => `hop:${x.meta.id}` === id);
      if (h) void this.hop(h.meta);
    }
  }

  protected emptyDrag(dx: number, dy: number): void {
    const k = THREE.MathUtils.degToRad(this.camera.fov) / this.shell.renderer.domElement.clientHeight;
    this.look.yaw += dx * k;
    this.look.pitch = THREE.MathUtils.clamp(this.look.pitch + dy * k, -1.4, 1.4);
  }

  protected wheel(e: WheelEvent): void {
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * Math.exp(e.deltaY * 0.001), 30, 95);
    this.camera.updateProjectionMatrix();
  }

  protected thumb(i: number, x: number): void {
    const armed = this.snapArmed.get(i) ?? true;
    if (armed && Math.abs(x) > 0.7) {
      // stick right = turn right: the world turns counter-clockwise (+Y), bringing what was on the right to the front
      this.content.rotation.y += THREE.MathUtils.degToRad(x > 0 ? SNAP_DEG : -SNAP_DEG);
      this.snapArmed.set(i, false);
    } else if (Math.abs(x) < 0.3) this.snapArmed.set(i, true);
  }

  protected back(): void {
    this.onBack();
  }

  leave(): void {
    super.leave();
    this.hdAbort?.abort();
    this.loadToken++;
  }

  // ── Frame ─────────────────────────────────────────────────────────────

  protected update(dt: number): void {
    const host = this.shell.host;
    if (this.xr) {
      // keep the snap-turn when thumbsticks rest (they report ~0 then)
      for (const h of host.hands) if (h.source?.gamepad && Math.abs(h.source.gamepad.axes[2] ?? 0) < 0.3) this.snapArmed.set(h.index, true);
      if (host.head.valid) {
        this.content.position.set(host.head.position.x, 0, host.head.position.z);
        this.sphere.position.y = host.head.position.y;
        this.placePanel();
      }
    } else {
      this.content.position.set(0, 0, 0);
      this.sphere.position.y = EYE_DESKTOP;
      this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, 'YXZ');
    }
    this.updateCompass(dt);
    if (!this.xr) this.debug?.tick();
    const eye = this.eye();
    // the place being visited, floating in its direction
    if (this.pano && this.poi) {
      const B = this.poiBearing(this.pano);
      const d = haversine(this.pano.lat, this.pano.lon, this.poi.lat, this.poi.lon);
      const [x, z] = headingDir(worldHeadingOf(B, this.pano.heading, this.rotation));
      tmpV.set(x * 18, eye.y + 2.2, z * 18).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.content.rotation.y);
      tmpV.x += this.content.position.x;
      tmpV.z += this.content.position.z;
      this.poiTag.show(d < NEAR_M ? this.poi.name : `${this.poi.name} · ${Math.round(d)} m`, tmpV, eye, 0.05);
    }
    // floor markers: highlight and label the hovered one
    let label: Hotspot | null = null;
    for (const h of this.hotspots) {
      const hot = this.hoverIds.has(`hop:${h.meta.id}`);
      h.group.scale.setScalar(hot ? 1.25 : 1);
      if (hot) label = h;
    }
    if (label) {
      label.group.getWorldPosition(tmpV);
      tmpV.y += 0.35;
      this.hopTag.show(`${Math.round(label.distance)} m`, tmpV, eye, 0.035);
    } else this.hopTag.hide();
  }

  /** North's world heading: the picture's compass, its sphere rotation and the snap turn. */
  get northHeading(): number | null {
    if (!this.pano) return null;
    return worldHeadingOf(0, this.pano.heading, this.rotation) - THREE.MathUtils.radToDeg(this.content.rotation.y);
  }

  private updateCompass(dt: number) {
    const north = this.northHeading;
    this.roseHud.visible = !this.xr && north !== null;
    this.roseXR.visible = this.xr && north !== null && this.shell.host.head.valid;
    if (north === null) return;
    if (this.xr) {
      this.roseXR.setNorth(north, this.roseXR.group.rotation.y);
      this.roseXR.update(dt);
    } else {
      // bottom-left, above the street bar
      placeHud(this.roseHud, this.camera, this.shell.renderer.domElement, 78, 190);
      this.roseHud.setNorth(north, viewYaw(this.camera.quaternion));
      this.roseHud.update(dt);
    }
  }

  /** The XR panel sits low in front of the user and only follows when they turn well away. */
  private placePanel() {
    const host = this.shell.host;
    const f = host.headForward(tmpV);
    const yaw = Math.atan2(f.x, f.z);
    if (this.panelYaw === null || Math.abs(THREE.MathUtils.euclideanModulo(yaw - this.panelYaw + Math.PI, Math.PI * 2) - Math.PI) > 0.8) this.panelYaw = yaw;
    const p = host.head.position;
    this.panel.mesh.position.set(p.x + Math.sin(this.panelYaw) * 0.62, p.y - 0.42, p.z + Math.cos(this.panelYaw) * 0.62);
    this.panel.mesh.lookAt(p);
    // compass just left of the panel (as the user sees it), tipped up toward them
    const off = 0.654 / 2 + 0.08;
    this.roseXR.group.position.set(this.panel.mesh.position.x + Math.cos(this.panelYaw) * off, p.y - 0.42, this.panel.mesh.position.z - Math.sin(this.panelYaw) * off);
    this.roseXR.group.rotation.set(0.5, this.panelYaw + Math.PI, 0, 'YXZ');
    this.roseXR.group.scale.setScalar(0.06 / 1.55);
  }
}
