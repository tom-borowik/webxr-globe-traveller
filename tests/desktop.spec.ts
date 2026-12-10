// Desktop: deep links, every Paris POI's street view loads (curated Panoramax pictures are still online),
// and hopping to a neighbouring picture keeps compass directions fixed in the world.
import { test, expect, type Page } from '@playwright/test';

const settled = (page: Page, id: string) =>
  page.waitForFunction((i) => (window as any).gt?.shell.active?.id === i && !(window as any).gt.shell.switching, id, { timeout: 120_000 });

test('the boot loader shows until the globe is ready', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toBeVisible();
  await settled(page, 'globe');
  await expect(page.locator('#boot')).toHaveCount(0, { timeout: 5_000 });
});

test('full resolution shows download progress, then finishes', async ({ page }) => {
  await page.goto('/#paris/notre-dame'); // 18.5 MB original
  await settled(page, 'street');
  await expect(page.locator('.street-status')).toHaveText(/Full resolution: [\d.]+ of [\d.]+ MB \(\d+%\)/, { timeout: 60_000 });
  await expect(page.locator('.street-status')).toHaveText(/Full resolution loaded|^$/, { timeout: 120_000 });
  expect(await page.evaluate(() => (window as any).gt.street.hdLoaded)).toBe(true);
});

test('deep links open a city and a street view', async ({ page }) => {
  await page.goto('/#paris');
  await settled(page, 'city:paris');
  await expect(page.locator('.crumb')).toHaveText('Paris, France');
  await page.goto('/#paris/notre-dame');
  await settled(page, 'street');
  expect(await page.evaluate(() => (window as any).gt.street.pano?.id)).toBe('dd602ce3-6fca-4c1d-8a28-b1a2d212c1c4');
});

test('every Paris POI has a street view', async ({ page }) => {
  await page.goto('/#paris');
  await settled(page, 'city:paris');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids.length).toBe(7);
  for (const id of ids) {
    await page.evaluate((i) => (location.hash = `#paris/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    await page.screenshot({ path: `test-results/street-${id}.png` });
    await page.evaluate(() => (location.hash = '#paris'));
    await settled(page, 'city:paris');
  }
});

test('hopping keeps north fixed', async ({ page }) => {
  await page.goto('/#paris/arc-de-triomphe');
  await settled(page, 'street');
  await page.waitForFunction(() => (window as any).gt.street.hotspots.length > 0, null, { timeout: 60_000 });
  const before = await page.evaluate(() => {
    const s = (window as any).gt.street;
    return { id: s.pano.id, northAt: (270 - s.rotation - s.pano.heading + 720) % 360, target: s.hotspots[0].meta.id };
  });
  await page.evaluate(() => {
    const s = (window as any).gt.street;
    return s.hop(s.hotspots[0].meta);
  });
  const after = await page.evaluate(() => {
    const s = (window as any).gt.street;
    return { id: s.pano.id, northAt: (270 - s.rotation - s.pano.heading + 720) % 360 };
  });
  expect(after.id).toBe(before.target);
  expect(Math.abs(after.northAt - before.northAt)).toBeLessThan(1e-6);
});
