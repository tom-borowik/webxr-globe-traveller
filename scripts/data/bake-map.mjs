#!/usr/bin/env node
// Render a destination's map once from OpenStreetMap vector tiles (OpenFreeMap: no key, no limits) into an
// image the app ships: public/maps/<id>-<style>.jpg + .json (the exact bounds, for placing pins).
//   node scripts/data/bake-map.mjs <destination-id> [style=liberty]
// Used where no open raster tiles are allowed in a distributed app (tile.openstreetmap.org forbids it,
// CARTO now needs a key). Rendering at build time also means no second WebGL context on the headset.
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const [id, style = 'liberty'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync('src/data/destinations.json', 'utf8'));
const dest = data.destinations.find((d) => d.id === id);
if (!dest?.map?.bbox) throw new Error(`no destination "${id}" with a map bbox`);
const [w, s, e, n] = dest.map.bbox;

// CSS size: wide enough for detail; height from the bbox's Web Mercator aspect so the image covers it exactly.
// Rendered at pixelRatio 2, so labels stay readable on a ~1 m tabletop in XR.
const CSS_W = 1800;
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const CSS_H = Math.round((CSS_W * (mercY(n) - mercY(s))) / (((e - w) * Math.PI) / 180));
const RATIO = 2;

const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: CSS_W, height: CSS_H } });
p.on('pageerror', (err) => console.error('page:', err.message));
await p.setContent(`<!doctype html><html><head><style>html,body,#m{margin:0;width:${CSS_W}px;height:${CSS_H}px}</style></head><body><div id="m"></div></body></html>`);
await p.addStyleTag({ path: 'node_modules/maplibre-gl/dist/maplibre-gl.css' });
await p.addScriptTag({ path: 'node_modules/maplibre-gl/dist/maplibre-gl.js' });
const out = await p.evaluate(
  ({ bbox, style, ratio }) =>
    new Promise((resolve, reject) => {
      const map = new maplibregl.Map({
        container: 'm',
        style: `https://tiles.openfreemap.org/styles/${style}`,
        bounds: [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        fitBoundsOptions: { padding: 0 },
        interactive: false,
        attributionControl: false,
        pixelRatio: ratio,
        canvasContextAttributes: { preserveDrawingBuffer: true },
        fadeDuration: 0,
      });
      map.on('error', (ev) => console.error(ev.error?.message));
      const timer = setTimeout(() => reject(new Error('map did not settle in 120 s')), 120000);
      map.once('idle', () => {
        clearTimeout(timer);
        const bd = map.getBounds();
        resolve({
          jpeg: map.getCanvas().toDataURL('image/jpeg', 0.9).split(',')[1],
          bbox: [bd.getWest(), bd.getSouth(), bd.getEast(), bd.getNorth()],
          width: map.getCanvas().width,
          height: map.getCanvas().height,
          zoom: map.getZoom(),
        });
      });
    }),
  { bbox: dest.map.bbox, style, ratio: RATIO },
);
await b.close();
const base = `public/maps/${id}-${style}`;
fs.writeFileSync(`${base}.jpg`, Buffer.from(out.jpeg, 'base64'));
const meta = { bbox: out.bbox, width: out.width, height: out.height, zoom: Math.round(out.zoom * 100) / 100, style, source: 'OpenFreeMap / OpenMapTiles, data © OpenStreetMap contributors', rendered: new Date().toISOString().slice(0, 10) };
fs.writeFileSync(`${base}.json`, JSON.stringify(meta, null, 2) + '\n');
console.log(`wrote ${base}.jpg (${out.width}×${out.height}, zoom ${meta.zoom}, ${(fs.statSync(`${base}.jpg`).size / 1e6).toFixed(1)} MB) and .json`);
