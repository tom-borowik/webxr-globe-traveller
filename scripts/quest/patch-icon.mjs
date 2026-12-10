// Make the launcher icon fill the Quest tile (re-applied after every `bubblewrap update`).
// Bubblewrap's adaptive icon is a white layer with ic_maskable inset 8.5 dp on each side, so the art only
// covers ~84% of the tile and shows a white frame. Use the (full-bleed, opaque) maskable art as the whole
// background instead.
import fs from 'node:fs';
const f = 'quest-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml';
fs.writeFileSync(
  f,
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Patched by scripts/quest/patch-icon.mjs: full-bleed icon, no white inset frame. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_maskable" />
    <foreground android:drawable="@android:color/transparent" />
</adaptive-icon>
`,
);
// Wide launcher art: android:banner (16:9) on the application and the launcher activity. The Quest library
// shows a sideloaded app's square icon small in a wide tile; a banner is Android's way to supply wide art.
const res = 'quest-app/app/src/main/res/drawable-nodpi';
fs.mkdirSync(res, { recursive: true });
fs.copyFileSync('scripts/quest/banner.png', `${res}/banner.png`);
const mf = 'quest-app/app/src/main/AndroidManifest.xml';
let m = fs.readFileSync(mf, 'utf8');
if (!m.includes('android:banner')) {
  m = m.replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@mipmap/ic_launcher"\n        android:banner="@drawable/banner"');
  m = m.replace('<activity android:name="LauncherActivity"', '<activity android:name="LauncherActivity"\n            android:banner="@drawable/banner"');
  fs.writeFileSync(mf, m);
}
console.log('patched launcher icon: full bleed + banner');
