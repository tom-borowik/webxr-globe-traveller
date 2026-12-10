// Dev: screenshot a POI's info card on desktop and in emulated XR.   node scripts/dev/card-shot.mjs [poi-id]
import { chromium } from '@playwright/test';
const id = process.argv[2] || 'eiffel-tower';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const settledCity = () => p.waitForFunction(() => window.gt?.shell.active?.id === 'city:paris' && !window.gt.shell.switching, null, { timeout: 120000 });
await p.goto('http://localhost:5173/#paris');
await settledCity();
await p.evaluate((i) => { const c = window.gt.shell.active; c.showPoi(c.pins.find((x) => x.poi.id === i).poi); }, id);
await p.waitForTimeout(2000);
await p.screenshot({ path: `test-results/card-${id}-desktop.png` });
await p.goto('http://localhost:5173/tests/xr/app-test.html?xr=auto#paris');
await p.waitForFunction(() => window.xrt?.presenting() && window.xrt.activeId() === 'city:paris' && window.xrt.settled(), null, { timeout: 120000 });
await p.evaluate((i) => {
  const c = window.gt.shell.active;
  c.showPoi(c.pins.find((x) => x.poi.id === i).poi);
  // look at the card
  const d = window.xrt.device;
  const q = new (c.root.quaternion.constructor)();
  const card = c.card.panel.mesh.getWorldPosition(c.root.position.clone());
  const dir = card.sub(d.position).normalize();
  const yaw = Math.atan2(-dir.x, -dir.z);
  const pitch = Math.asin(dir.y);
  q.setFromEuler(new (c.root.rotation.constructor)(pitch, yaw, 0, 'YXZ'));
  d.quaternion.set(q.x, q.y, q.z, q.w);
}, id);
await p.waitForTimeout(2500);
await p.screenshot({ path: `test-results/card-${id}-xr.png` });
await b.close();
console.log('ok');
