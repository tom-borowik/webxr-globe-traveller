// Debug panel for curating a 3D photo gallery (desktop, `?debug`): the photos in use (drop, reorder) and
// every other photo in the place's Commons category, fetched live. Clicking a candidate previews it flat
// (its depth map is only made by `npm run gallery`); Copy gives the list for the POI's `gallery.files`.

import { usable, type GalleryCandidate } from '../../data/gallery-pick';
import { icon } from '../../ui/icons';
import type { GalleryPhoto, GalleryScene } from './gallery-scene';

const API = 'https://commons.wikimedia.org/w/api.php';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const strip = (html = '') => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

interface Candidate extends GalleryCandidate {
  thumb: string;
  big: string;
  author: string;
  url: string;
}

async function json(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

/** Every file in a Commons category and its direct subcategories, with thumbnails (Commons allows CORS with origin=*). */
async function categoryFiles(cat: string): Promise<Candidate[]> {
  const q = (p: Record<string, string>) => `${API}?${new URLSearchParams({ format: 'json', origin: '*', action: 'query', ...p })}`;
  const sub = await json(q({ list: 'categorymembers', cmtitle: `Category:${cat}`, cmtype: 'subcat', cmlimit: '50' }));
  const cats = [cat, ...(sub.query?.categorymembers ?? []).map((m: { title: string }) => m.title.replace(/^Category:/, ''))];
  const out: Candidate[] = [];
  for (const c of cats) {
    const j = await json(
      q({ generator: 'categorymembers', gcmtitle: `Category:${c}`, gcmtype: 'file', gcmlimit: '500', prop: 'imageinfo', iiprop: 'size|mime|url|extmetadata', iiurlwidth: '1280', iiextmetadatafilter: 'Artist|LicenseShortName|DateTimeOriginal' }),
    );
    for (const p of Object.values(j.query?.pages ?? {}) as { title: string; imageinfo?: Record<string, any>[] }[]) {
      const ii = p.imageinfo?.[0];
      if (!ii) continue;
      const m = ii.extmetadata ?? {};
      out.push({
        file: p.title.replace(/^File:/, ''),
        width: ii.width,
        height: ii.height,
        mime: ii.mime,
        licence: strip(m.LicenseShortName?.value),
        date: strip(m.DateTimeOriginal?.value),
        author: strip(m.Artist?.value) || 'Unknown',
        url: ii.descriptionurl,
        big: ii.thumburl,
        thumb: String(ii.thumburl).replace(/\/\d+px-/, '/330px-'), // a standard Wikimedia step (others are refused)
      });
    }
  }
  return out;
}

async function categoryOf(scene: GalleryScene): Promise<string> {
  const poi = scene.poi!;
  if (poi.gallery?.category) return poi.gallery.category;
  const j = await json(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetclaims', format: 'json', origin: '*', entity: poi.wikidata ?? '', property: 'P373' })}`);
  const c = j.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
  if (!c) throw new Error('no Commons category');
  return c;
}

export class GalleryDebug {
  readonly el = document.createElement('aside');
  /** The working list (Commons file names), starting as the baked gallery. */
  private picks: string[] = [];
  private cands: Candidate[] = [];
  private loadedFor = '';
  private note = '';

  constructor(private scene: GalleryScene) {
    this.el.className = 'debug-panel gallery-debug';
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dbg]');
      if (!b) return;
      const f = b.dataset.file ?? '';
      const i = this.picks.indexOf(f);
      switch (b.dataset.dbg) {
        case 'show':
          this.show(f);
          break;
        case 'add':
          if (i < 0) this.picks.push(f);
          break;
        case 'drop':
          if (i >= 0) this.picks.splice(i, 1);
          break;
        case 'up':
          if (i > 0) [this.picks[i - 1], this.picks[i]] = [this.picks[i], this.picks[i - 1]];
          break;
        case 'reset':
          this.picks = scene.photos.map((p) => p.file);
          break;
        case 'copy':
          void this.copy(b);
          return;
      }
      this.render();
    });
  }

  /** The gallery or the photo on show changed. */
  refresh(): void {
    const { dest, poi } = this.scene;
    if (!dest || !poi) return;
    const key = `${dest.id}/${poi.id}`;
    if (key !== this.loadedFor) {
      this.loadedFor = key;
      this.picks = this.scene.photos.map((p) => p.file);
      this.cands = [];
      this.note = 'Loading the Commons category…';
      categoryOf(this.scene)
        .then(categoryFiles)
        .then((c) => {
          if (this.loadedFor !== key) return;
          this.cands = c.sort((a, b) => Number(usable(b)) - Number(usable(a)) || a.file.localeCompare(b.file));
          this.note = '';
          this.render();
        })
        .catch((e) => {
          this.note = `Commons failed: ${e.message}`;
          this.render();
        });
    }
    this.render();
  }

  /** A gallery photo shows with its depth; any other candidate shows flat. */
  private show(file: string) {
    const baked = this.scene.photos.findIndex((p) => p.file === file);
    if (baked >= 0) return this.scene.go(baked);
    const c = this.cands.find((x) => x.file === file);
    if (!c) return;
    const photo: GalleryPhoto = { file, src: c.big, w: c.width, h: c.height, title: file.replace(/\.[a-z]+$/i, ''), author: c.author, licence: c.licence, url: c.url, date: c.date };
    void this.scene.showPhoto(photo);
  }

  private thumbOf(file: string) {
    return this.cands.find((c) => c.file === file)?.thumb ?? '';
  }

  private row(file: string, inList: boolean) {
    const c = this.cands.find((x) => x.file === file);
    const on = this.scene.shown?.file === file;
    const meta = c ? `${c.width}×${c.height} · ${esc(c.licence)}${c.date ? ` · ${esc(c.date.slice(0, 4))}` : ''}${usable(c) ? '' : ' · <b>not auto</b>'}` : '';
    const thumb = this.thumbOf(file);
    return `<li class="${on ? 'current' : ''}">
      <button class="dbg-main dbg-photo" data-dbg="show" data-file="${esc(file)}" title="Show this photo">
        ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : '<span class="dbg-noimg"></span>'}
        <span><span class="dbg-id">${esc(file)}</span><span class="dbg-meta">${meta}</span></span>
      </button>
      ${inList
        ? `<button class="dbg-btn" data-dbg="up" data-file="${esc(file)}" title="Move up">↑</button><button class="dbg-btn" data-dbg="drop" data-file="${esc(file)}" title="Remove">${icon('close', 14)}</button>`
        : `<button class="dbg-btn" data-dbg="add" data-file="${esc(file)}" title="Add to the gallery">+</button>`}
    </li>`;
  }

  private render() {
    const { dest, poi } = this.scene;
    if (!dest || !poi) return;
    const others = this.cands.filter((c) => !this.picks.includes(c.file));
    const changed = this.picks.join('\n') !== this.scene.photos.map((p) => p.file).join('\n');
    this.el.innerHTML = `
      <header><strong>Debug · ${esc(dest.id)}/${esc(poi.id)}</strong><span>${this.picks.length} photos${changed ? ' · edited' : ''}</span></header>
      <p class="dbg-hint">Click a photo to see it (photos not baked yet show flat). Add, drop and reorder, then copy the list and paste it to Claude.</p>
      <div class="dbg-actions">
        <button class="btn primary" data-dbg="copy">${icon('copy', 16)}<span>Copy list</span></button>
        <button class="btn ghost" data-dbg="reset">Reset</button>
      </div>
      <h4>In the gallery</h4>
      <ul>${this.picks.map((f) => this.row(f, true)).join('')}</ul>
      <h4>Other photos in the category${this.cands.length ? ` (${others.length})` : ''}</h4>
      ${this.note ? `<p class="dbg-hint">${esc(this.note)}</p>` : ''}
      <ul>${others.map((c) => this.row(c.file, false)).join('')}</ul>`;
  }

  private async copy(btn: HTMLElement) {
    const { dest, poi } = this.scene;
    const text = JSON.stringify({ poi: `${dest!.id}/${poi!.id}`, gallery: this.picks });
    try {
      await navigator.clipboard.writeText(text);
      btn.classList.add('done');
      setTimeout(() => btn.classList.remove('done'), 1200);
    } catch {
      window.prompt('Copy this:', text);
    }
  }
}
