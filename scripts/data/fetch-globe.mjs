#!/usr/bin/env node
// Download the globe's open data into public/ (run once; the outputs are committed):
//  - public/textures/earth.jpg   NASA Blue Marble ("Whole world - land and oceans", public domain), 3840×1920
//    via Wikimedia Commons (eoimages.gsfc.nasa.gov is often unreachable).
//  - public/data/borders.json    Natural Earth 110m land boundary lines (public domain), as [[lon,lat],…] lines
//    rounded to 0.01°.
import fs from 'node:fs';

const UA = { 'User-Agent': 'globe-traveller-build/0.1 (educational WebXR app)' };
const TEXTURE =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4d/Whole_world_-_land_and_oceans.jpg/3840px-Whole_world_-_land_and_oceans.jpg';
const BORDERS = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_boundary_lines_land.geojson';

async function get(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
}

fs.mkdirSync('public/textures', { recursive: true });
fs.mkdirSync('public/data', { recursive: true });

const img = Buffer.from(await (await get(TEXTURE)).arrayBuffer());
fs.writeFileSync('public/textures/earth.jpg', img);
console.log(`public/textures/earth.jpg ${(img.length / 1e6).toFixed(1)} MB`);

const geo = await (await get(BORDERS)).json();
const r2 = (v) => Math.round(v * 100) / 100;
const lines = [];
for (const f of geo.features) {
  const g = f.geometry;
  const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  for (const p of parts) lines.push(p.map(([lon, lat]) => [r2(lon), r2(lat)]));
}
fs.writeFileSync('public/data/borders.json', JSON.stringify(lines));
console.log(`public/data/borders.json ${lines.length} lines`);
