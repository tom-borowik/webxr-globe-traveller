#!/usr/bin/env node
// Copy the controller / hand models used on Meta Quest from @webxr-input-profiles/assets
// into public/xr-profiles/, so XR works offline (three.js loads them from jsDelivr by
// default). Only Meta profiles + generic hands are included (~3 MB); profilesList.json is
// filtered to match, so unknown controllers fall back gracefully (ray only, no model).
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'node_modules/@webxr-input-profiles/assets/dist/profiles';
const DST = 'public/xr-profiles';
const KEEP = ['meta-quest-touch-plus', 'meta-quest-touch-plus-v2', 'meta-quest-touch-pro', 'oculus-touch-v3', 'oculus-touch-v2', 'generic-hand'];

fs.rmSync(DST, { recursive: true, force: true });
fs.mkdirSync(DST, { recursive: true });
for (const id of KEEP) fs.cpSync(path.join(SRC, id), path.join(DST, id), { recursive: true });
const list = JSON.parse(fs.readFileSync(path.join(SRC, 'profilesList.json'), 'utf8'));
const filtered = Object.fromEntries(Object.entries(list).filter(([id]) => KEEP.includes(id)));
fs.writeFileSync(path.join(DST, 'profilesList.json'), JSON.stringify(filtered, null, 2));
console.log(`xr-profiles: copied ${KEEP.length} profiles to ${DST}`);
