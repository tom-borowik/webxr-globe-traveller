// The 3D photo gallery in emulated XR (IWER, Meta Quest 3): opens in front of the user, browses with the
// thumbstick and the panel's Next key, and B returns to the map.
import { test, expect, type Page } from '@playwright/test';

const frames = (page: Page, n = 10) =>
  page.evaluate(
    (k) =>
      new Promise<void>((r) => {
        let i = 0;
        const s = (window as any).xrt.session();
        if (!s) return r();
        const f = () => (++i >= k ? r() : s.requestAnimationFrame(f));
        s.requestAnimationFrame(f);
      }),
    n,
  );
const settled = (page: Page, id: string) =>
  page.waitForFunction((i) => (window as any).xrt.activeId() === i && (window as any).xrt.settled(), id, { timeout: 120_000 });
const index = (page: Page) => page.evaluate(() => (window as any).xrt.gt().gallery.index as number);

test('XR: Schindler’s Factory 3D photo gallery', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/tests/xr/app-test.html?xr=auto#krakow/schindler-factory/gallery');
  await page.waitForFunction(() => (window as any).xrt?.presenting(), null, { timeout: 60_000 });
  await settled(page, 'gallery');
  await frames(page, 10);

  // the photo stands in front of the head, with its depth map, and fills the middle of the view
  const s = await page.evaluate(() => {
    const g = (window as any).xrt.gt().gallery;
    return { photos: g.photos.length, depth: !!g.shown?.depth, side: (window as any).xrt.sideways(g.holder.position.toArray()) };
  });
  expect(s.photos).toBe(10);
  expect(s.depth).toBe(true);
  expect(Math.abs(s.side)).toBeLessThan(0.05);
  const px = await page.evaluate(() => (window as any).xrt.centrePixel());
  expect(px[0] + px[1] + px[2]).toBeGreaterThan(60);
  await page.screenshot({ path: 'test-results/xr-gallery-1.png' });

  // thumbstick right: next photo (once per push)
  await page.evaluate(() => (window as any).xrt.device.controllers.right.updateAxes('thumbstick', 1, 0));
  await frames(page, 4);
  await page.evaluate(() => (window as any).xrt.device.controllers.right.updateAxes('thumbstick', 0, 0));
  await frames(page, 20);
  expect(await index(page)).toBe(1);

  // the panel's Next key
  expect(await page.evaluate(() => (window as any).xrt.aimAtButton('street', 'next'))).not.toBeNull();
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.press('right', 'trigger', 1));
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.press('right', 'trigger', 0));
  await frames(page, 20);
  expect(await index(page)).toBe(2);
  await page.screenshot({ path: 'test-results/xr-gallery-2.png' });

  // B: back to the map, same session
  await page.evaluate(() => (window as any).xrt.press('right', 'b-button', 1));
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.press('right', 'b-button', 0));
  await settled(page, 'city:krakow');
  expect(errors).toEqual([]);
});
