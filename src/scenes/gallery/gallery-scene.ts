// 3D photo gallery for a place without street view: Wikimedia Commons photos baked with a depth map each
// (npm run gallery; Depth Anything V2 Small), shown one at a time as a relief. In XR each eye sees the
// real geometry, so the photo is stereoscopic; on desktop the camera follows the mouse a little (parallax).
// Desktop: Prev/Next, thumbnails, ←/→. XR: panel keys, thumbstick left/right, B/Y back to the map.

import * as THREE from 'three';
import { BaseScene, type Pick, type Source } from '../../app/base-scene';
import type { AppShell } from '../../app/app';
import type { Destination, POI } from '../../data';
import { CanvasPanel, wrapText } from '../../xr/panel';
import { THEME } from '../../theme/theme';
import { audioButtons, pressAudioButton } from '../../ui/audio-buttons';
import { icon } from '../../ui/icons';
import { DEBUG } from '../../app/debug';
import { GalleryDebug } from './gallery-debug';

export interface GalleryPhoto {
  /** Commons file name. */
  file: string;
  /** Files in the gallery folder (absent for a debug preview of a Commons candidate). */
  src: string;
  depth?: string;
  w: number;
  h: number;
  title: string;
  author: string;
  licence: string;
  /** Commons page. */
  url: string;
  date?: string;
}

/** Relief depth as a fraction of the photo's width (far parts sink back by this much). */
const RELIEF = 0.075;
const DESK_DIST = 2.4;
/** The photo sits a little above the view's centre, clear of the thumbnails and the bar. */
const DESK_Y = 0.27;
const XR_DIST = 2.0;
const XR_WIDTH = 1.9;
const FADE_S = 0.22;
const tmpV = new THREE.Vector3();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const baseUrl = () => new URL(import.meta.env.BASE_URL, document.baseURI);
export const galleryDir = (d: Destination, poi: POI) => new URL(`gallery/${d.id}-${poi.id}/`, baseUrl()).href;

export class GalleryScene extends BaseScene {
  readonly id = 'gallery';
  title = '';
  dest: Destination | null = null;
  poi: POI | null = null;
  photos: GalleryPhoto[] = [];
  index = 0;
  /** The photo on show (a gallery photo, or a debug preview). */
  shown: GalleryPhoto | null = null;
  readonly photo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private uniforms = { depthMap: { value: null as THREE.Texture | null }, relief: { value: 0 } };
  private border: THREE.Mesh;
  readonly holder = new THREE.Group();
  readonly panel = new CanvasPanel(1900, 300, 0.84);
  private loader = new THREE.TextureLoader();
  private cache = new Map<string, Promise<THREE.Texture>>();
  private fade: { t: number; next: { photo: GalleryPhoto; map: THREE.Texture; depth: THREE.Texture | null } | null } | null = null;
  private mouse = { x: 0, y: 0 };
  private parallax = new THREE.Vector2();
  private snapArmed = new Map<number, boolean>();
  private loadToken = 0;
  private ui: { caption: HTMLElement; count: HTMLElement; thumbs: HTMLElement };
  readonly debug: GalleryDebug | null = DEBUG ? new GalleryDebug(this) : null;
  onBack: () => void = () => {};

  constructor(shell: AppShell) {
    super(shell);
    this.background = new THREE.Color(0x05080d);
    const geo = new THREE.PlaneGeometry(1, 1, 256, 256);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false });
    // push each vertex back by (1 - depth): near (white) stays on the plane, far sinks by `relief`
    mat.onBeforeCompile = (s) => {
      s.uniforms.depthMap = this.uniforms.depthMap;
      s.uniforms.relief = this.uniforms.relief;
      s.vertexShader = 'uniform sampler2D depthMap;\nuniform float relief;\n' + s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\ttransformed.z += (texture2D(depthMap, uv).r - 1.0) * relief;',
      );
    };
    this.photo = new THREE.Mesh(geo, mat);
    this.photo.name = 'gallery-photo';
    this.border = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0b1626, toneMapped: false }));
    this.holder.add(this.border, this.photo);
    this.scene.add(this.holder, this.panel.mesh);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1));

    this.dom.innerHTML = `
      <div class="gallery-thumbs"></div>
      <div class="street-bar gallery-bar">
        <button class="btn ghost" data-act="back">${icon('map')}<span>Map</span></button>
        <div class="street-meta"><strong class="street-title"></strong><span class="street-credit gallery-caption"></span></div>
        <span class="gallery-count"></span>
        <button class="btn ghost round" data-act="prev" aria-label="Previous photo">${icon('prev')}</button>
        <button class="btn ghost round" data-act="next" aria-label="Next photo">${icon('next')}</button>
      </div>
      <p class="hint">Move the mouse to see the depth · ← → or the arrows to browse</p>`;
    this.ui = {
      caption: this.dom.querySelector('.gallery-caption')!,
      count: this.dom.querySelector('.gallery-count')!,
      thumbs: this.dom.querySelector('.gallery-thumbs')!,
    };
    this.dom.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-thumb]');
      if (!t) return;
      if (t.dataset.thumb) return void this.go(Number(t.dataset.thumb));
      if (t.dataset.act === 'back') this.onBack();
      if (t.dataset.act === 'prev') this.step(-1);
      if (t.dataset.act === 'next') this.step(1);
    });
    if (this.debug) this.dom.append(this.debug.el);
    window.addEventListener('keydown', (e) => {
      if (!this.active || this.xr || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
      if (e.key === 'ArrowRight') this.step(1);
      if (e.key === 'ArrowLeft') this.step(-1);
    });
    shell.renderer.domElement.addEventListener('pointermove', (e) => {
      const r = shell.renderer.domElement.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.mouse.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    });
    shell.host.on('reset', () => this.active && this.xr && this.placeXR());
    shell.narrator.on('change', () => this.active && this.drawPanel());
  }

  /** Choose the place (call through shell.go's `before`, like street view). */
  open(dest: Destination, poi: POI): void {
    this.dest = dest;
    this.poi = poi;
    this.title = `${poi.name} · ${dest.name}`;
  }

  async prepare(): Promise<void> {
    const { dest, poi } = this;
    if (!dest || !poi) throw new Error('No place chosen');
    const r = await fetch(new URL('manifest.json', galleryDir(dest, poi)));
    if (!r.ok) throw new Error(`No photo gallery for ${poi.name} yet`);
    const list = (await r.json()) as GalleryPhoto[];
    if (!list.length) throw new Error(`No photo gallery for ${poi.name} yet`);
    this.clearCache();
    this.photos = list;
    this.index = 0;
    const [map, depth] = await this.textures(list[0]);
    this.apply(list[0], map, depth);
  }

  enter(): void {
    super.enter();
    if (this.dest && this.poi) void this.shell.narrator.ensure(`poi:${this.dest.id}/${this.poi.id}`);
    this.renderThumbs();
    this.updateInfo();
    this.preloadAround(this.index);
  }

  leave(): void {
    super.leave();
    this.loadToken++;
    this.fade = null;
  }

  // ── Photos ────────────────────────────────────────────────────────────

  private url(p: GalleryPhoto, file: string) {
    return /^https?:/.test(file) ? file : new URL(file, galleryDir(this.dest!, this.poi!)).href;
  }

  private texture(url: string, colour: boolean): Promise<THREE.Texture> {
    let t = this.cache.get(url);
    if (!t) {
      t = this.loader.loadAsync(url).then((tex) => {
        tex.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 4;
        return tex;
      });
      t.catch(() => this.cache.delete(url));
      this.cache.set(url, t);
    }
    return t;
  }

  private textures(p: GalleryPhoto): Promise<[THREE.Texture, THREE.Texture | null]> {
    return Promise.all([this.texture(this.url(p, p.src), true), p.depth ? this.texture(this.url(p, p.depth), false) : Promise.resolve(null)]);
  }

  private clearCache() {
    for (const t of this.cache.values()) void t.then((tex) => tex.dispose()).catch(() => {});
    this.cache.clear();
  }

  private preloadAround(i: number) {
    const n = this.photos.length;
    for (const k of [i + 1, i - 1]) if (n > 1) void this.textures(this.photos[(k + n) % n]).catch(() => {});
  }

  /** Put a photo on the mesh, sized to its aspect. */
  private apply(p: GalleryPhoto, map: THREE.Texture, depth: THREE.Texture | null) {
    this.shown = p;
    const mat = this.photo.material;
    mat.map = map;
    mat.needsUpdate = true;
    this.uniforms.depthMap.value = depth ?? FLAT;
    this.layoutPhoto();
  }

  step(d: number): void {
    const n = this.photos.length;
    if (n) this.go((this.index + d + n) % n);
  }

  go(i: number): void {
    const p = this.photos[i];
    if (!p) return;
    this.index = i;
    void this.showPhoto(p);
  }

  /** Cross-fade to a photo (a gallery one, or a debug preview). */
  async showPhoto(p: GalleryPhoto): Promise<void> {
    const token = ++this.loadToken;
    this.updateInfo(p);
    try {
      const [map, depth] = await this.textures(p);
      if (token !== this.loadToken) return;
      this.fade = { t: 0, next: { photo: p, map, depth } };
      this.preloadAround(this.index);
    } catch {
      if (token === this.loadToken) this.shell.hud.toast(`Couldn't load "${p.title}"`);
    }
  }

  // ── UI ────────────────────────────────────────────────────────────────

  private credit(p: GalleryPhoto) {
    return `© ${p.author} · ${p.licence} · Wikimedia Commons${p.date ? ` · ${p.date.slice(0, 4)}` : ''}`;
  }

  private updateInfo(p = this.shown) {
    if (!p || !this.poi) return;
    const inGallery = this.photos.indexOf(p) >= 0 || p === this.photos[this.index];
    this.dom.querySelector('.street-title')!.textContent = `${this.poi.name} · ${p.title}`;
    this.ui.caption.innerHTML = `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(this.credit(p))}${icon('external', 12)}</a>`;
    this.ui.count.textContent = inGallery ? `${this.index + 1} / ${this.photos.length}` : 'preview';
    for (const [i, el] of [...this.ui.thumbs.children].entries()) el.classList.toggle('on', inGallery && i === this.index);
    this.drawPanel();
    this.debug?.refresh();
  }

  private renderThumbs() {
    this.ui.thumbs.innerHTML = this.photos
      .map((p, i) => `<button data-thumb="${i}" title="${esc(p.title)}"><img src="${esc(this.url(p, p.src))}" alt="" loading="lazy"></button>`)
      .join('');
  }

  private drawPanel() {
    const p = this.shown;
    this.panel.set(
      (c) => {
        c.textAlign = 'left';
        c.textBaseline = 'alphabetic';
        c.fillStyle = THEME.text;
        c.font = `700 50px ${THEME.font}`;
        c.fillText(this.poi?.name ?? '', 50, 90, 760);
        c.fillStyle = THEME.text2;
        c.font = `400 32px ${THEME.font}`;
        if (p) wrapText(c, p.title, 50, 145, 760, 40, 1);
        c.fillStyle = THEME.muted;
        c.font = `400 28px ${THEME.font}`;
        if (p) wrapText(c, this.credit(p), 50, 195, 760, 36, 1);
        c.fillStyle = THEME.accent;
        c.font = `500 28px ${THEME.font}`;
        c.fillText(`${this.index + 1} / ${this.photos.length} · thumbstick to browse`, 50, 255, 760);
      },
      [
        { id: 'prev', label: '', icon: 'prev', x: 830, y: 65, w: 140, h: 170 },
        { id: 'next', label: '', icon: 'next', x: 985, y: 65, w: 140, h: 170 },
        { id: 'back', label: 'Map', icon: 'map', x: 1140, y: 65, w: 230, h: 170 },
        ...audioButtons(this.shell.narrator.state, 1385, 65, 240, 170, 15),
      ],
    );
  }

  // ── Layout ────────────────────────────────────────────────────────────

  /** Size the photo to its aspect: fixed width in XR, fit to the window on desktop. */
  private layoutPhoto() {
    const p = this.shown;
    if (!p) return;
    const aspect = p.w / p.h;
    let w: number;
    if (this.xr) w = XR_WIDTH;
    else {
      const visH = 2 * DESK_DIST * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
      const visW = visH * this.camera.aspect;
      // leave room for the bar below and the header above
      w = Math.min(visW * 0.76, visH * 0.53 * aspect);
    }
    const h = w / aspect;
    this.photo.scale.set(w, h, 1);
    this.uniforms.relief.value = RELIEF * w;
    this.border.scale.set(w + 0.06 * w * 0.5, h + 0.06 * w * 0.5, 1);
    this.border.position.z = -RELIEF * w - 0.01;
  }

  protected layout(): void {
    this.panel.mesh.visible = this.xr;
    if (this.xr) return this.placeXR();
    this.holder.position.set(0, DESK_Y, -DESK_DIST);
    this.holder.rotation.set(0, 0, 0);
    this.camera.position.set(0, 0, 0);
    this.camera.lookAt(0, DESK_Y, -DESK_DIST);
    this.layoutPhoto();
  }

  /** In XR: ~2 m in front of the head at eye height, facing it; the panel below. */
  private placeXR() {
    const host = this.shell.host;
    if (!host.head.valid) return;
    const f = host.headForward(tmpV);
    const yaw = Math.atan2(-f.x, -f.z);
    const h = host.head.position;
    this.holder.position.set(h.x + f.x * XR_DIST, h.y - 0.05, h.z + f.z * XR_DIST);
    this.holder.rotation.set(0, yaw, 0);
    this.layoutPhoto();
    const ph = this.photo.scale.y;
    this.panel.mesh.position.set(h.x + f.x * (XR_DIST - 0.6), h.y - 0.05 - ph / 2 - 0.08, h.z + f.z * (XR_DIST - 0.6));
    this.panel.mesh.rotation.set(-0.35, yaw, 0, 'YXZ');
  }

  // ── Input ─────────────────────────────────────────────────────────────

  protected pick(ray: THREE.Ray): Pick | null {
    if (!this.xr) return null;
    const h = this.panel.hit(ray);
    return h ? { id: h.button ? `btn:${h.button}` : 'panel', distance: h.distance } : null;
  }

  protected hover(ids: Set<string>): void {
    const b = [...ids].find((x) => x.startsWith('btn:'));
    this.panel.setHover(b ? b.slice(4) : null);
  }

  protected select(id: string, _source: Source): void {
    if (!id.startsWith('btn:')) return;
    const b = id.slice(4);
    if (b === 'prev') this.step(-1);
    else if (b === 'next') this.step(1);
    else if (b === 'back') this.onBack();
    else pressAudioButton(b, this.shell.narrator);
  }

  protected thumb(i: number, x: number): void {
    const armed = this.snapArmed.get(i) ?? true;
    if (armed && Math.abs(x) > 0.7) {
      this.step(x > 0 ? 1 : -1);
      this.snapArmed.set(i, false);
    } else if (Math.abs(x) < 0.3) this.snapArmed.set(i, true);
  }

  protected back(): void {
    this.onBack();
  }

  // ── Frame ─────────────────────────────────────────────────────────────

  protected update(dt: number): void {
    const host = this.shell.host;
    if (this.xr) {
      for (const h of host.hands) if (h.source?.gamepad && Math.abs(h.source.gamepad.axes[2] ?? 0) < 0.3) this.snapArmed.set(h.index, true);
      if (!this.holder.userData.placed && host.head.valid) {
        this.placeXR();
        this.holder.userData.placed = true;
      }
    } else {
      this.holder.userData.placed = false;
      // parallax: the camera drifts with the mouse and keeps looking at the photo
      const k = 1 - Math.exp(-dt * 6);
      this.parallax.x += (this.mouse.x * 0.35 - this.parallax.x) * k;
      this.parallax.y += (-this.mouse.y * 0.2 - this.parallax.y) * k;
      this.camera.position.set(this.parallax.x, this.parallax.y, 0);
      this.camera.lookAt(0, DESK_Y, -DESK_DIST);
      if (this.shown) this.layoutPhoto();
    }
    // cross-fade: out, swap, in
    const mat = this.photo.material;
    if (this.fade) {
      this.fade.t += dt;
      if (this.fade.next && this.fade.t >= FADE_S) {
        const n = this.fade.next;
        this.apply(n.photo, n.map, n.depth);
        this.fade = { t: 0, next: null };
      }
      mat.opacity = this.fade.next ? 1 - this.fade.t / FADE_S : Math.min(1, this.fade.t / FADE_S);
      if (!this.fade.next && this.fade.t >= FADE_S) this.fade = null;
    } else mat.opacity = 1;
  }
}

/** Depth map for a photo without one (a debug preview): flat, everything on the front plane. */
const FLAT = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();
