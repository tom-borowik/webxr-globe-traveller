#!/usr/bin/env node
// List 360° street-imagery candidates around each POI's viewpoint, to pick a good "pano" id for
// src/data/destinations.json:   node scripts/data/curate-panos.mjs [poi-id] [radius-m]
// Uses each destination's source: Panoramax (default) or Mapillary (needs MAPILLARY_TOKEN, read from
// the environment or .env.local). Without a curated id the app searches live around the viewpoint.
import fs from 'node:fs';
import { PanoramaxProvider } from '../../src/imagery/panoramax.ts';
import { MapillaryProvider } from '../../src/imagery/mapillary.ts';

function envToken() {
  const env = process.env.MAPILLARY_TOKEN || process.env.VITE_MAPILLARY_TOKEN;
  if (env) return env;
  try {
    const m = /^(?:VITE_)?MAPILLARY_TOKEN=(.+)$/m.exec(fs.readFileSync('.env.local', 'utf8'));
    return m?.[1].trim().replace(/^["']|["']$/g, '');
  } catch {
    return undefined;
  }
}

const [only, radius = '80'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync('src/data/destinations.json', 'utf8'));
const providers = { panoramax: new PanoramaxProvider(), mapillary: new MapillaryProvider({ token: envToken() }) };
for (const d of data.destinations) {
  const px = providers[d.imagery ?? 'panoramax'];
  for (const p of d.pois ?? []) {
    if (only && p.id !== only) continue;
    if (!px.available) {
      console.log(`\n${p.id}: ${px.name} is not configured (set MAPILLARY_TOKEN in .env.local)`);
      continue;
    }
    const v = p.viewpoint ?? p;
    const list = await px.findNear(v.lat, v.lon, Number(radius));
    console.log(`\n${p.id} [${px.name}] (${list.length} panoramas within ${radius} m of ${v.lat},${v.lon})${p.pano ? `  curated: ${p.pano}` : ''}`);
    for (const m of list.slice(0, 8)) {
      const dist = Math.round(Math.hypot((m.lat - v.lat) * 111320, (m.lon - v.lon) * 111320 * Math.cos((v.lat * Math.PI) / 180)));
      console.log(`  ${m.id}  ${String(dist).padStart(3)} m  ${m.capturedAt.slice(0, 10)}  ${m.width}×${m.height}  ${m.licence}  ${m.author}\n    ${m.urls.preview}`);
    }
  }
}
