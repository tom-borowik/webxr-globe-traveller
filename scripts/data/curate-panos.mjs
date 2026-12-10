#!/usr/bin/env node
// List 360° Panoramax candidates around each POI's viewpoint, to pick a good "pano" id for
// src/data/destinations.json:   node scripts/data/curate-panos.mjs [poi-id] [radius-m]
// Without a curated id the app searches live around the viewpoint and takes the nearest.
import fs from 'node:fs';
import { PanoramaxProvider } from '../../src/imagery/panoramax.ts';

const [only, radius = '80'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync('src/data/destinations.json', 'utf8'));
const px = new PanoramaxProvider();
for (const d of data.destinations) {
  for (const p of d.pois ?? []) {
    if (only && p.id !== only) continue;
    const v = p.viewpoint ?? p;
    const list = await px.findNear(v.lat, v.lon, Number(radius));
    console.log(`\n${p.id} (${list.length} panoramas within ${radius} m of ${v.lat},${v.lon})${p.pano ? `  curated: ${p.pano}` : ''}`);
    for (const m of list.slice(0, 8)) {
      const dist = Math.round(Math.hypot((m.lat - v.lat) * 111320, (m.lon - v.lon) * 111320 * Math.cos((v.lat * Math.PI) / 180)));
      console.log(`  ${m.id}  ${String(dist).padStart(3)} m  ${m.capturedAt.slice(0, 10)}  ${m.width}×${m.height}  ${m.licence}  ${m.author}\n    ${m.urls.preview}`);
    }
  }
}
