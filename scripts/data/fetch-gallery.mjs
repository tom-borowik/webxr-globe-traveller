#!/usr/bin/env node
// Bake a place's 3D photo gallery, step 1: pick up to 10 photos from its Wikimedia Commons category and
// download them. Step 2 (tools/depth) resizes them and adds a depth map each. Both: npm run gallery -- <dest>/<poi>
//
//   category: the POI's gallery.category, else its Wikidata item's Commons category (P373), plus direct subcategories
//   choice:   gallery.files when set (the ?debug override), else pickGallery() in src/data/gallery-pick.ts
//   files:    public/gallery/<dest>-<poi>/NN.jpg (Wikimedia's standard 1920/1280 px thumbnails, never originals)
//             + manifest.json (title, author, licence, Commons page) — tools/depth fills in w/h and depth
//
// Requests go through curl: Node's fetch sometimes times out on Wikimedia from here while curl works.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pickGallery } from '../../src/data/gallery-pick.ts';

const UA = 'globe-traveller-build/0.1 (educational WebXR app)';
const [target] = process.argv.slice(2);
if (!target?.includes('/')) {
  console.error('usage: node scripts/data/fetch-gallery.mjs <destination>/<poi>');
  process.exit(1);
}
const [destId, poiId] = target.split('/');
const data = JSON.parse(fs.readFileSync('src/data/destinations.json', 'utf8'));
const poi = data.destinations.find((d) => d.id === destId)?.pois?.find((p) => p.id === poiId);
if (!poi) throw new Error(`no POI ${target}`);
const cfg = poi.gallery ?? {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, { binary = false, tries = 5 } = {}) {
  for (let i = 0; ; i++) {
    await sleep(350);
    try {
      const out = execFileSync('curl', ['-sfL', '--max-time', '90', '-A', UA, url], { maxBuffer: 64 << 20 });
      return binary ? out : JSON.parse(out.toString('utf8'));
    } catch (e) {
      if (i >= tries) throw new Error(`failed: ${url} (${e.message.split('\n')[0]})`);
      const wait = 2000 * 2 ** i;
      console.warn(`  retrying in ${wait / 1000} s`);
      await sleep(wait);
    }
  }
}

const api = (params) => `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`;
const strip = (html) => (html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
function artistName(raw) {
  const a = strip(raw);
  const assumed = /No machine-readable author provided\.\s*(.+?)\s+assumed/i.exec(a);
  return (assumed ? assumed[1] : a).replace(/~commonswiki\b/g, '') || 'Unknown';
}

async function category() {
  if (cfg.category) return cfg.category;
  const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=${poi.wikidata}&property=P373`);
  const c = j.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
  if (!c) throw new Error(`${poi.wikidata} has no Commons category (P373): set gallery.category`);
  return c;
}

/** Files of a category with size, type and credit metadata (continues past 500). */
async function files(cat, type = 'file') {
  const out = [];
  let cont = {};
  do {
    const j = await get(
      api({
        action: 'query',
        generator: 'categorymembers',
        gcmtitle: `Category:${cat}`,
        gcmtype: type,
        gcmlimit: '500',
        ...(type === 'file' ? { prop: 'imageinfo', iiprop: 'size|mime|url|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription|DateTimeOriginal' } : {}),
        ...cont,
      }),
    );
    out.push(...Object.values(j.query?.pages ?? {}));
    cont = j.continue ?? null;
  } while (cont);
  return out;
}

const cat = await category();
console.log(`${target}: Commons category "${cat}"`);
const subcats = (await files(cat, 'subcat')).map((p) => p.title.replace(/^Category:/, ''));
const pages = [];
for (const c of [cat, ...subcats]) pages.push(...(await files(c)));
const meta = new Map();
for (const p of pages) {
  const ii = p.imageinfo?.[0];
  if (!ii) continue;
  const m = ii.extmetadata ?? {};
  const file = p.title.replace(/^File:/, '');
  meta.set(file, {
    file,
    width: ii.width,
    height: ii.height,
    mime: ii.mime,
    licence: strip(m.LicenseShortName?.value),
    date: strip(m.DateTimeOriginal?.value),
    author: artistName(m.Artist?.value),
    description: strip(m.ImageDescription?.value),
    url: ii.descriptionurl,
  });
}
const chosen = pickGallery([...meta.values()], cfg.files);
console.log(`  ${meta.size} files in ${1 + subcats.length} categories → ${chosen.length} chosen${cfg.files ? ' (override)' : ''}`);
if (cfg.files) for (const f of cfg.files) if (!meta.has(f)) console.warn(`  not in the category: ${f}`);

const dir = path.join('public/gallery', `${destId}-${poiId}`);
fs.mkdirSync(dir, { recursive: true });
const prev = fs.existsSync(path.join(dir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) : [];
const manifest = [];
for (const [i, c] of chosen.entries()) {
  const m = meta.get(c.file);
  const n = String(i + 1).padStart(2, '0');
  const src = `${n}.jpg`;
  const old = prev.find((x) => x.src === src);
  // keep the resized copy and its depth when the same photo is already in this slot
  if (!(old?.file === c.file && fs.existsSync(path.join(dir, src)))) {
    const w = c.width >= c.height ? 1920 : 1280; // Wikimedia's standard thumbnail steps
    const j = await get(api({ action: 'query', prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(Math.min(w, c.width)), titles: `File:${c.file}` }));
    const thumb = Object.values(j.query.pages)[0].imageinfo[0].thumburl;
    fs.writeFileSync(path.join(dir, src), await get(thumb, { binary: true }));
    fs.rmSync(path.join(dir, `${n}-depth.png`), { force: true });
    console.log(`  ${src} ← ${c.file}`);
  }
  const title = (m.description && m.description.length <= 140 ? m.description : '') || c.file.replace(/\.[a-z]+$/i, '').replace(/_/g, ' ');
  manifest.push({ file: c.file, src, depth: `${n}-depth.png`, title, author: m.author, licence: m.licence, url: m.url, date: m.date.slice(0, 10), ...(old?.file === c.file ? { w: old.w, h: old.h } : {}) });
}
// drop slots beyond the new count
for (const f of fs.readdirSync(dir)) {
  const k = /^(\d\d)(-depth\.png|\.jpg)$/.exec(f);
  if (k && Number(k[1]) > chosen.length) fs.rmSync(path.join(dir, f));
}
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(`wrote ${dir}/manifest.json (${manifest.length} photos)`);
