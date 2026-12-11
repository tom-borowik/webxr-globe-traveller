// Globe Traveller in emulated XR (IWER, Meta Quest 3): globe → Paris → Eiffel Tower → street view → back,
// all in one session, driven with the emulated right controller.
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

async function trigger(page: Page, button = 'trigger') {
  await frames(page, 3);
  await page.evaluate((b) => (window as any).xrt.press('right', b, 1), button);
  await frames(page, 3);
  await page.evaluate((b) => (window as any).xrt.press('right', b, 0), button);
  await frames(page, 3);
}

test('XR: globe → Paris → Eiffel Tower street view → back, in one session', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // name the failing resource (the console only says "Failed to load resource: …404")
  const failed: string[] = [];
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url().slice(0, 140)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/tests/xr/app-test.html?xr=auto');
  await page.waitForFunction(() => (window as any).xrt?.presenting(), null, { timeout: 60_000 });
  await settled(page, 'globe');
  await page.evaluate(() => ((window as any).__s0 = (window as any).xrt.session()));
  await frames(page, 10);

  // Controller models (Quest Touch Plus) are lit: their materials get the environment map, else they render black
  await page.waitForFunction(() => {
    const mats: any[] = [];
    for (const h of (window as any).xrt.gt().shell.host.hands) h.grip.traverse((o: any) => o.isMesh && mats.push(o.material));
    return mats.length > 0 && mats.every((m) => m.envMap);
  }, null, { timeout: 60_000 });

  // The globe is placed centred in front of the head
  const centre = await page.evaluate(() => (window as any).xrt.gt().globe.root.position.toArray());
  expect(Math.abs(await page.evaluate((p) => (window as any).xrt.sideways(p), centre))).toBeLessThan(0.005);
  await page.screenshot({ path: 'test-results/xr-1-globe.png' });

  // Turn Paris to the front (thumbstick-free: the same animation a pin click runs), then point and click
  await page.evaluate(() => {
    const g = (window as any).xrt.gt().globe;
    g.focus(g.pins.find((p: any) => p.dest.id === 'paris').dest);
    g.card.hide();
  });
  await frames(page, 90);
  expect(await page.evaluate(() => (window as any).xrt.aimAtPin('paris'))).not.toBeNull();
  await trigger(page);
  expect(await page.evaluate(() => (window as any).xrt.gt().globe.card.data?.title)).toBe('Paris');
  await frames(page, 5);
  await page.screenshot({ path: 'test-results/xr-2-globe-card.png' });

  // Visit Paris from the card
  expect(await page.evaluate(() => (window as any).xrt.aimAtButton('card', 'visit'))).not.toBeNull();
  await trigger(page);
  await settled(page, 'city:paris');
  await frames(page, 10);
  await page.screenshot({ path: 'test-results/xr-3-city.png' });
  // the compass rides on the map base in XR; the desktop screen-corner one is hidden
  expect(await page.evaluate(() => { const c = (window as any).xrt.gt().shell.active; return [c.roseMap.group.visible, c.roseHud.group.visible]; })).toEqual([true, false]);

  // Move the map: grip anywhere, move the hand, let go; then trigger-drag on an empty corner of the map
  const rootPos = () => page.evaluate(() => (window as any).xrt.gt().shell.active.root.position.toArray());
  const p0 = await rootPos();
  await page.evaluate(() => (window as any).xrt.aimAt([0, 1.2, -1]));
  await frames(page, 2);
  await page.evaluate(() => (window as any).xrt.press('right', 'squeeze', 1));
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.device.controllers.right.position.x += 0.2);
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.press('right', 'squeeze', 0));
  await frames(page, 3);
  const p1 = await rootPos();
  expect(p1[0] - p0[0]).toBeCloseTo(0.2, 2);
  expect(p1[1]).toBeCloseTo(p0[1], 3);

  const corner = await page.evaluate(() => (window as any).xrt.mapPoint(-0.45, 0.45));
  await page.evaluate((c) => (window as any).xrt.aimAt(c), corner);
  await frames(page, 2);
  await page.evaluate(() => (window as any).xrt.press('right', 'trigger', 1));
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.device.controllers.right.position.y += 0.1);
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.press('right', 'trigger', 0));
  await frames(page, 3);
  const p2 = await rootPos();
  expect(p2[1] - p1[1]).toBeCloseTo(0.1, 2);
  // the map stays level while it moves
  expect(await page.evaluate(() => { const r = (window as any).xrt.gt().shell.active.root.rotation; return Math.abs(r.x) + Math.abs(r.z); })).toBeLessThan(1e-9);

  // Eiffel Tower pin → card → Street view
  expect(await page.evaluate(() => (window as any).xrt.aimAtPin('eiffel-tower'))).not.toBeNull();
  await trigger(page);
  expect(await page.evaluate(() => (window as any).xrt.gt().shell.active.card.data?.title)).toBe('Eiffel Tower');
  await frames(page, 5);
  expect(await page.evaluate(() => (window as any).xrt.aimAtButton('card', 'street'))).not.toBeNull();
  await trigger(page);
  await settled(page, 'street');
  await frames(page, 10);

  // The panorama surrounds the user: textured pixels ahead and behind
  const ahead = await page.evaluate(() => (window as any).xrt.centrePixel());
  expect(ahead[0] + ahead[1] + ahead[2]).toBeGreaterThan(60);
  await page.screenshot({ path: 'test-results/xr-4-street.png' });
  await page.evaluate(() => {
    const d = (window as any).xrt.device;
    d.quaternion.set(0, 1, 0, 0); // turn the head 180°
  });
  await frames(page, 5);
  const behind = await page.evaluate(() => (window as any).xrt.centrePixel());
  expect(behind[0] + behind[1] + behind[2]).toBeGreaterThan(60);
  await page.screenshot({ path: 'test-results/xr-5-street-behind.png' });
  await page.evaluate(() => (window as any).xrt.device.quaternion.set(0, 0, 0, 1));
  await frames(page, 3);

  // Compass beside the panel: on, and its N settled on world north
  const rose = () => page.evaluate(() => {
    const st = (window as any).xrt.gt().street;
    const r = st.roseXR;
    const want = (((st.northHeading + (r.group.rotation.y * 180) / Math.PI) % 360) + 360) % 360;
    const off = Math.abs(((r.northInFrame - want + 540) % 360) - 180);
    return { visible: r.group.visible, hud: st.roseHud.group.visible, north: st.northHeading as number, off };
  });
  await frames(page, 30);
  const r0 = await rose();
  expect([r0.visible, r0.hud]).toEqual([true, false]);
  expect(r0.off).toBeLessThan(2);

  // Snap turn: stick right turns the view right, so the landmark straight ahead ends up on the left
  const tagSide = () => page.evaluate(() => (window as any).xrt.sideways((window as any).xrt.gt().street.poiTag.sprite.position.toArray()));
  expect(Math.abs(await tagSide())).toBeLessThan(0.5);
  await page.evaluate(() => (window as any).xrt.device.controllers.right.updateAxes('thumbstick', 1, 0));
  await frames(page, 3);
  await page.evaluate(() => (window as any).xrt.device.controllers.right.updateAxes('thumbstick', 0, 0));
  await frames(page, 3);
  expect(await tagSide()).toBeLessThan(-5);
  // ...and north turns 30° anticlockwise with the world; the rose follows
  await frames(page, 30);
  const r1 = await rose();
  expect((((r0.north - r1.north) % 360) + 360) % 360).toBeCloseTo(30, 3);
  expect(r1.off).toBeLessThan(2);

  // Narration: the place's clip plays; the panel's Mute key mutes it, and mute carries over to the map
  expect(await page.evaluate(() => (window as any).xrt.gt().shell.narrator.state.clip)).toBe('poi:paris/eiffel-tower');
  expect(await page.evaluate(() => (window as any).xrt.aimAtButton('street', 'audio-mute'))).not.toBeNull();
  await trigger(page);
  expect(await page.evaluate(() => (window as any).xrt.gt().shell.narrator.state.muted)).toBe(true);
  expect(await page.evaluate(() => (window as any).xrt.gt().street.panel.buttons.find((b: any) => b.id === 'audio-mute').label)).toBe('Unmute');

  // B returns to the map, still in the same session
  await trigger(page, 'b-button');
  await settled(page, 'city:paris');
  expect(await page.evaluate(() => (window as any).xrt.session() === (window as any).__s0)).toBe(true);
  expect(await page.evaluate(() => (window as any).xrt.gt().shell.narrator.state.muted)).toBe(true);
  expect(await page.evaluate(() => (window as any).xrt.gt().shell.active.controls.buttons.find((b: any) => b.id === 'audio-mute').label)).toBe('Unmute');
  expect(errors, failed.join('\n')).toEqual([]);
});
