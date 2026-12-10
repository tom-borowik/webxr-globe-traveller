// Dev: report what the emulated Quest 3 controllers load (profile, meshes, materials, envMap).
import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage();
const log = [];
p.on('console', (m) => log.push(m.text()));
p.on('requestfailed', (r) => log.push('FAILED ' + r.url()));
p.on('response', (r) => r.url().includes('xr-profiles') && log.push(`${r.status()} ${r.url()}`));
await p.goto('http://localhost:5173/tests/xr/app-test.html?xr=auto');
await p.waitForFunction(() => window.xrt?.presenting(), null, { timeout: 60000 });
await p.waitForTimeout(8000);
console.log(JSON.stringify(await p.evaluate(() => window.xrt.gt().shell.host.hands.map((h) => {
  const meshes = [];
  h.grip.traverse((o) => o.isMesh && meshes.push({ name: o.name, type: o.material.type, metal: o.material.metalness, env: !!o.material.envMap }));
  return { profiles: h.source?.profiles, children: h.grip.children.map((c) => c.type + ':' + c.constructor.name + ':' + (c.envMap ? 'env' : 'noenv')), meshes: meshes.slice(0, 4), n: meshes.length };
})), null, 1));
console.log(log.filter((l) => /xr-profiles|FAILED|controller|profile/i.test(l)).join('\n'));
await b.close();
