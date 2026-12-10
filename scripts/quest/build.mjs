#!/usr/bin/env node
// Build the signed Globe Traveller APK: npm run quest:build
// Needs ~/.config/step-explorer/android.env loaded (keystore passwords) and the toolchain in ~/.bubblewrap.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

if (!process.env.BUBBLEWRAP_KEYSTORE_PASSWORD) {
  console.error('Load the signing env first: set -a; . ~/.config/step-explorer/android.env; set +a');
  process.exit(1);
}
execSync('node scripts/quest/patch-gradle.mjs', { stdio: 'inherit' });
execSync('node scripts/quest/patch-icon.mjs', { stdio: 'inherit' });
execSync('npx bubblewrap build --skipPwaValidation', { cwd: 'quest-app', stdio: 'inherit' });
const twa = JSON.parse(fs.readFileSync('quest-app/twa-manifest.json', 'utf8'));
fs.mkdirSync('dist-apk', { recursive: true });
const out = `dist-apk/globe-traveller-${twa.appVersionName}-${twa.appVersionCode}.apk`;
fs.copyFileSync('quest-app/app-release-signed.apk', out);
console.log(`\nAPK ready: ${out}`);
