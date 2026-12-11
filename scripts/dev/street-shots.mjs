// Dev: screenshot every street view of a destination (needs `npm run dev`), to check each one faces its place.
//   node scripts/dev/street-shots.mjs [destination-id]   → test-results/street-<poi>.png
import { chromium } from '@playwright/test';

const dest = process.argv[2] || 'paris';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(`http://localhost:5173/#${dest}`);
await p.waitForFunction((c) => window.gt?.shell.active?.id === c && !window.gt.shell.switching, `city:${dest}`, { timeout: 120000 });
const pois = await p.evaluate(() => window.gt.shell.active.pins.map((x) => ({ id: x.poi.id, street: x.poi.streetView !== false })));
for (const { id, street } of pois) {
  if (!street) {
    console.log(`${id}: no street view (by design)`);
    continue;
  }
  await p.evaluate((i) => (location.hash = i), `#${dest}/${id}`);
  try {
    await p.waitForFunction((i) => window.gt.shell.active?.id === 'street' && !window.gt.shell.switching && window.gt.street.poi?.id === i && window.gt.street.pano, id, { timeout: 90000 });
    await p.waitForTimeout(1500);
    const s = await p.evaluate(() => { const s = window.gt.street; return { provider: s.provider.name, pano: s.pano.id, heading: s.pano.heading, hotspots: s.hotspots.length }; });
    await p.screenshot({ path: `test-results/street-${id}.png` });
    console.log(`${id}: ${s.provider} ${s.pano} heading ${s.heading.toFixed(1)} hotspots ${s.hotspots}`);
  } catch (err) {
    console.log(`${id}: FAILED ${err.message.split('\n')[0]}`, await p.locator('.toast').textContent().catch(() => ''));
  }
  await p.evaluate((d) => (location.hash = d), `#${dest}`);
  await p.waitForFunction((c) => window.gt.shell.active?.id === c && !window.gt.shell.switching, `city:${dest}`, { timeout: 60000 });
}
console.log(errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
await b.close();
