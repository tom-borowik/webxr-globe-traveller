// Dev: load Edinburgh street views on a site with Meta's domains blocked (as tracker protection / content
// blockers do), in Chromium and Firefox.   node scripts/dev/blocked-meta-check.mjs [base-url]
import { chromium, firefox } from '@playwright/test';

const base = process.argv[2] || 'https://globe-traveller.pages.dev';
const blocked = (url) => url.hostname === 'graph.mapillary.com' || /(^|\.)fbcdn\.net$/.test(url.hostname);
for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  const b = await type.launch(name === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : {});
  const ctx = await b.newContext();
  let direct = 0;
  await ctx.route(blocked, (r) => (direct++, r.abort()));
  const p = await ctx.newPage();
  for (const id of ['edinburgh-castle', 'arthurs-seat', 'national-museum']) {
    await p.goto(`${base}/#edinburgh/${id}`);
    try {
      await p.waitForFunction((i) => window.gt?.shell.active?.id === 'street' && !window.gt.shell.switching && window.gt.street.poi?.id === i && window.gt.street.pano, id, { timeout: 120000 });
      await p.waitForFunction(() => window.gt.street.hdLoaded, null, { timeout: 120000 }).catch(() => {});
      console.log(`${name} ${id}: ok (${await p.evaluate(() => window.gt.street.pano.id)}, full resolution ${await p.evaluate(() => window.gt.street.hdLoaded)})`);
    } catch {
      console.log(`${name} ${id}: FAILED, toast: ${await p.locator('.toast').textContent().catch(() => '')}`);
    }
  }
  console.log(`${name}: direct requests to Meta domains: ${direct}`);
  await b.close();
}
