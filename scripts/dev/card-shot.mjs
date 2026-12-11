// Dev: screenshot a POI's info card on desktop and in emulated XR (needs `npm run dev`).
//   node scripts/dev/card-shot.mjs [poi-id] [destination-id]
import { chromium } from '@playwright/test';

const id = process.argv[2] || 'eiffel-tower';
const dest = process.argv[3] || 'paris';
const city = `city:${dest}`;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });

await p.goto(`http://localhost:5173/#${dest}`);
await p.waitForFunction((c) => window.gt?.shell.active?.id === c && !window.gt.shell.switching, city, { timeout: 120000 });
await p.evaluate((i) => {
  const c = window.gt.shell.active;
  c.showPoi(c.pins.find((x) => x.poi.id === i).poi);
}, id);
await p.waitForTimeout(2000);
await p.screenshot({ path: `test-results/card-${id}-desktop.png` });

await p.goto(`http://localhost:5173/tests/xr/app-test.html?xr=auto#${dest}`);
await p.waitForFunction((c) => window.xrt?.presenting() && window.xrt.activeId() === c && window.xrt.settled(), city, { timeout: 120000 });
await p.evaluate((i) => {
  const c = window.gt.shell.active;
  c.showPoi(c.pins.find((x) => x.poi.id === i).poi);
  // turn the emulated head toward the card
  const d = window.xrt.device;
  const card = c.card.panel.mesh.getWorldPosition(c.root.position.clone());
  const dir = card.sub(d.position).normalize();
  const q = new c.root.quaternion.constructor().setFromEuler(new c.root.rotation.constructor(Math.asin(dir.y), Math.atan2(-dir.x, -dir.z), 0, 'YXZ'));
  d.quaternion.set(q.x, q.y, q.z, q.w);
}, id);
await p.waitForTimeout(2500);
await p.screenshot({ path: `test-results/card-${id}-xr.png` });
await b.close();
console.log(`wrote test-results/card-${id}-{desktop,xr}.png`);
