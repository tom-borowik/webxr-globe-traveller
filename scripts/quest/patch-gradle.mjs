// Meta's required tweaks for Quest PWA builds (re-applied after every `bubblewrap update`):
//  - targetSdk 34 (with lint suppression) and compileSdk 34
//  - jcenter() (shut down) → mavenCentral()
import fs from 'node:fs';
const app = 'quest-app/app/build.gradle';
const root = 'quest-app/build.gradle';
let a = fs.readFileSync(app, 'utf8');
a = a.replace(/compileSdkVersion \d+/, 'compileSdkVersion 34');
a = a.replace(/(\s*)(?:\/\/noinspection ExpiredTargetSdkVersion\s*)?targetSdkVersion \d+/, '$1//noinspection ExpiredTargetSdkVersion$1targetSdkVersion 34');
fs.writeFileSync(app, a);
fs.writeFileSync(root, fs.readFileSync(root, 'utf8').replace(/jcenter\(\)/g, 'mavenCentral()'));
console.log('patched gradle: compileSdk/targetSdk 34, mavenCentral');
