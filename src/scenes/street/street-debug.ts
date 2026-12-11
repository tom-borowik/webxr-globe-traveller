// Debug panel for curating street views (desktop, `?debug`): lists other 360° pictures near the place,
// lets you look at each one in place, and copies its id with the direction you are looking, ready to
// paste into destinations.json (`pano`, `facing`).

import type { PanoMeta } from '../../imagery/provider';
import { bearing, haversine } from '../../geo/coords';
import { icon } from '../../ui/icons';
import type { StreetScene } from './street-scene';

const RADIUS_M = 150;
const MAX_ROWS = 40;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class StreetDebug {
  readonly el = document.createElement('aside');
  private list: PanoMeta[] = [];
  /** The curated picture, kept so it stays in the list after you look at others. */
  private curated: PanoMeta | null = null;
  private listFor = '';
  private lastTick = 0;

  constructor(private scene: StreetScene) {
    this.el.className = 'debug-panel';
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dbg]');
      if (!b) return;
      const id = b.dataset.id!;
      const meta = id === scene.pano?.id ? scene.pano : id === this.curated?.id ? this.curated : this.list.find((m) => m.id === id);
      if (b.dataset.dbg === 'view' && meta) void scene.showAlternative(meta);
      if (b.dataset.dbg === 'copy') void this.copy(id, b);
    });
  }

  /** The place or picture changed: redraw, and search again when the place changed. */
  refresh(): void {
    const { poi, dest, provider } = this.scene;
    if (!poi || !dest) return;
    const key = `${dest.id}/${poi.id}`;
    if (key !== this.listFor) {
      this.listFor = key;
      this.list = [];
      this.curated = null;
      this.render('Searching…');
      const v = poi.viewpoint ?? poi;
      provider
        .findNear(v.lat, v.lon, RADIUS_M, { limit: 200 })
        .then((list) => {
          if (this.listFor !== key) return;
          this.list = list.sort((a, b) => this.dist(a) - this.dist(b)).slice(0, MAX_ROWS);
          this.render();
        })
        .catch((e) => this.listFor === key && this.render(`Search failed: ${e.message}`));
    } else this.render();
    const pano = this.scene.pano;
    if (pano && pano.id === poi.pano) this.curated = pano;
  }

  /** Per frame: keep the "looking" bearing live (a few times a second). */
  tick(): void {
    const now = performance.now();
    if (now - this.lastTick < 200) return;
    this.lastTick = now;
    const out = this.el.querySelector('.dbg-look');
    const c = this.scene.viewCompass();
    if (out && c !== null) out.textContent = `${Math.round(c)}°`;
  }

  private dist(m: PanoMeta) {
    const p = this.scene.poi!;
    return haversine(m.lat, m.lon, p.lat, p.lon);
  }

  private row(m: PanoMeta, current: boolean) {
    const p = this.scene.poi!;
    const curated = m.id === p.pano;
    const date = m.capturedAt ? m.capturedAt.slice(0, 7) : '';
    const tags = [current ? '<b class="dbg-now">showing</b>' : '', curated ? '<b class="dbg-cur">curated</b>' : '', m.headingKnown === false ? '<b>no heading</b>' : '']
      .filter(Boolean)
      .join(' ');
    return `<li class="${current ? 'current' : ''}">
      <button class="dbg-main" data-dbg="view" data-id="${esc(m.id)}" title="Look at this picture">
        <span class="dbg-id">${esc(m.id)}</span>
        <span class="dbg-meta">${Math.round(this.dist(m))} m · place at ${Math.round(bearing(m.lat, m.lon, p.lat, p.lon))}° · ${esc(date)} · ${esc(m.author)} ${tags}</span>
      </button>
      <button class="dbg-btn" data-dbg="copy" data-id="${esc(m.id)}" title="Copy id and the direction you're looking">${icon('copy', 16)}</button>
      <a class="dbg-btn" href="${esc(m.pageUrl)}" target="_blank" rel="noopener" title="Open at ${esc(m.provider)}">${icon('external', 16)}</a>
    </li>`;
  }

  private render(note = '') {
    const { poi, dest, pano, provider } = this.scene;
    if (!poi || !dest) return;
    const all = this.curated && !this.list.some((m) => m.id === this.curated!.id) ? [this.curated, ...this.list] : this.list;
    const others = all.filter((m) => m.id !== pano?.id);
    this.el.innerHTML = `
      <header><strong>Debug · ${esc(dest.id)}/${esc(poi.id)}</strong><span>${esc(provider.name)} · within ${RADIUS_M} m</span></header>
      <p class="dbg-hint">Click a picture to look at it here. Turn to the best view, then copy: it copies the id and the direction you're looking (<span class="dbg-look">–</span>).</p>
      <ul>${pano ? this.row(pano, true) : ''}${others.map((m) => this.row(m, false)).join('')}</ul>
      ${note ? `<p class="dbg-hint">${esc(note)}</p>` : !others.length ? '<p class="dbg-hint">No other 360° pictures nearby.</p>' : ''}`;
    this.lastTick = 0;
    this.tick();
  }

  private async copy(id: string, btn: HTMLElement) {
    const { dest, poi } = this.scene;
    const facing = this.scene.pano?.id === id ? this.scene.viewCompass() : null;
    const text = JSON.stringify({ poi: `${dest!.id}/${poi!.id}`, pano: id, ...(facing !== null ? { facing: Math.round(facing) } : {}) });
    try {
      await navigator.clipboard.writeText(text);
      btn.classList.add('done');
      setTimeout(() => btn.classList.remove('done'), 1200);
    } catch {
      window.prompt('Copy this:', text);
    }
  }
}
