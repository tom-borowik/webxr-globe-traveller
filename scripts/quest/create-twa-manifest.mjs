#!/usr/bin/env node
// Non-interactive equivalent of `bubblewrap init --metaquest` for the Globe Traveller app.
// Builds quest-app/twa-manifest.json from the live web manifest, then run
//   npx bubblewrap update --skipVersionUpgrade --directory quest-app
// to generate the Android project.
//
// Signed with the same keystore as Auto Explorer.
// Env (from ~/.config/step-explorer/android.env): KEYSTORE_PATH, KEY_ALIAS, BUBBLEWRAP_KEYSTORE_PASSWORD
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { TwaManifest } from '@meta-quest/bubblewrap-core';

const WEB_MANIFEST = process.env.WEB_MANIFEST || 'https://globe-traveller.pages.dev/manifest.webmanifest';
// Bump for every APK you hand out (Android refuses to install a lower versionCode over a higher one).
const APP_VERSION = { code: 1, name: '1.0.0' };
const OUT_DIR = 'quest-app';
const { KEYSTORE_PATH, KEY_ALIAS = 'android', BUBBLEWRAP_KEYSTORE_PASSWORD } = process.env;
if (!KEYSTORE_PATH || !BUBBLEWRAP_KEYSTORE_PASSWORD) {
  console.error('Load ~/.config/step-explorer/android.env first (KEYSTORE_PATH, BUBBLEWRAP_KEYSTORE_PASSWORD).');
  process.exit(1);
}

// SHA-256 fingerprint of the signing certificate (public; goes into assetlinks.json)
const keytool = `${process.env.HOME}/.bubblewrap/jdk/jdk-17.0.11+9/bin/keytool`;
const listing = execFileSync(keytool, ['-list', '-v', '-keystore', KEYSTORE_PATH, '-alias', KEY_ALIAS, '-storepass', BUBBLEWRAP_KEYSTORE_PASSWORD], { encoding: 'utf8' });
const sha256 = /SHA256:\s*([0-9A-F:]+)/.exec(listing)?.[1];
if (!sha256) throw new Error('Could not read SHA256 fingerprint from keystore');

const twa = await TwaManifest.fromWebManifest(WEB_MANIFEST);
const prev = fs.existsSync(`${OUT_DIR}/twa-manifest.json`) ? JSON.parse(fs.readFileSync(`${OUT_DIR}/twa-manifest.json`, 'utf8')) : null;
Object.assign(twa, {
  packageId: 'dev.pages.globe_traveller',
  name: 'Globe Traveller',
  launcherName: 'Globe Traveller',
  isMetaQuest: true,
  horizonOSAppMode: 'immersive',
  enableNotifications: false,
  enableSiteSettingsShortcut: false,
  signingKey: { path: KEYSTORE_PATH, alias: KEY_ALIAS },
  fingerprints: [{ name: 'release', value: sha256 }],
  // index.html is served at / by Cloudflare Pages; ?xr=auto enters XR at launch (the launch is the user action).
  startUrl: '/?xr=auto',
  appVersionCode: Math.max(APP_VERSION.code, prev?.appVersionCode ?? 0),
  appVersionName: APP_VERSION.code >= (prev?.appVersionCode ?? 0) ? APP_VERSION.name : prev.appVersionName,
});
fs.mkdirSync(OUT_DIR, { recursive: true });
await twa.saveToFile(`${OUT_DIR}/twa-manifest.json`);
console.log(`wrote ${OUT_DIR}/twa-manifest.json (package ${twa.packageId}, start ${twa.startUrl}, mode ${twa.horizonOSAppMode})`);
console.log(`signing fingerprint ${sha256}`);

// Digital Asset Links: proves the site and the app belong together. Meta's immersive PWAs do
// not launch without it. Served from https://<host>/.well-known/assetlinks.json
const assetlinks = [
  {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: twa.packageId, sha256_cert_fingerprints: [sha256] },
  },
];
fs.mkdirSync('public/.well-known', { recursive: true });
fs.writeFileSync('public/.well-known/assetlinks.json', JSON.stringify(assetlinks, null, 2) + '\n');
console.log('wrote public/.well-known/assetlinks.json');
