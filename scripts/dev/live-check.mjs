// Smoke-test a deployed site: globe → Paris map → Eiffel Tower street view, no page errors.
//   node scripts/dev/live-check.mjs [https://globe-traveller.pages.dev]
import { chromium } from '@playwright/test';

const base = process.argv[2] || 'https://globe-traveller.pages.dev';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const settled = (id) => p.waitForFunction((i) => window.gt?.shell.active?.id === i && !window.gt.shell.switching, id, { timeout: 120000 });
for (const [hash, id] of [['', 'globe'], ['#paris', 'city:paris'], ['#paris/eiffel-tower', 'street']]) {
  await p.goto(`${base}/${hash}`);
  await settled(id);
  console.log(`ok ${id}`);
}
console.log('sw:', await p.evaluate(() => navigator.serviceWorker.ready.then(() => 'active')));
console.log(errs.length ? `errors: ${errs.join(' | ')}` : 'no errors');
await b.close();
