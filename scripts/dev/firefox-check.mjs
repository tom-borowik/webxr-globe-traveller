// Dev: walk the live (or given) site in Firefox and report failed requests and errors.
//   node scripts/dev/firefox-check.mjs [base-url]
import { firefox } from '@playwright/test';

const base = process.argv[2] || 'https://globe-traveller.pages.dev';
const b = await firefox.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const log = [];
p.on('pageerror', (e) => log.push(`pageerror: ${e.message}`));
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && log.push(`console.${m.type()}: ${m.text().slice(0, 200)}`));
p.on('requestfailed', (r) => log.push(`FAILED ${r.failure()?.errorText} ${r.url().replace(/access_token=[^&]+/, 'access_token=…').slice(0, 160)}`));
const at = async (hash, want) => {
  await p.goto(`${base}/${hash}`);
  try {
    await p.waitForFunction((w) => window.gt?.shell.active?.id === w && !window.gt.shell.switching, want, { timeout: 90000 });
    await p.waitForTimeout(3000);
    const toast = await p.locator('.toast:not([hidden])').textContent().catch(() => null);
    console.log(`${hash || '/'} → ${want} ok${toast ? `  TOAST: ${toast}` : ''}`);
  } catch {
    const toast = await p.locator('.toast:not([hidden])').textContent().catch(() => null);
    console.log(`${hash || '/'} → ${want} NOT REACHED; active=${await p.evaluate(() => window.gt?.shell.active?.id)} toast=${toast}`);
  }
};
for (const [h, w] of [['', 'globe'], ['#paris', 'city:paris'], ['#paris/louvre', 'street'], ['#edinburgh', 'city:edinburgh'], ['#edinburgh/edinburgh-castle', 'street'], ['#edinburgh/calton-hill', 'street']]) await at(h, w);
console.log(log.length ? log.join('\n') : 'no errors');
await b.close();
