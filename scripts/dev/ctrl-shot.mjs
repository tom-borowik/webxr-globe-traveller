// Dev: screenshot the emulated right controller close in front of the head, in street view (no scene lights).
import { chromium } from '@playwright/test';
const out = process.argv[2] || 'test-results/ctrl-shot.png';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1000, height: 800 } });
await p.goto('http://localhost:5173/tests/xr/app-test.html?xr=auto#paris/louvre');
await p.waitForFunction(() => window.xrt?.presenting() && window.xrt.activeId() === 'street' && window.xrt.settled(), null, { timeout: 120000 });
await p.evaluate(() => {
  const d = window.xrt.device;
  const c = d.controllers.right;
  c.position.set(d.position.x + 0.02, d.position.y - 0.05, d.position.z - 0.22);
  c.quaternion.set(0.38, 0.3, 0, 0.87);
});
await p.waitForTimeout(3000);
await p.screenshot({ path: out });
await b.close();
console.log('wrote', out);
