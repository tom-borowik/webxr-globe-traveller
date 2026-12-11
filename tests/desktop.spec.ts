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

test('Back while a street view is still loading is not lost', async ({ page }) => {
  await page.goto('/');
  await settled(page, 'globe');
  await page.evaluate(() => (location.hash = '#paris'));
  await settled(page, 'city:paris');
  // open a place from its card (pushes #paris/louvre once showing), then Back in the same tick: mid-switch
  const during = await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.onStreet(c.pins.find((x: any) => x.poi.id === 'louvre').poi);
    const switching = (window as any).gt.shell.switching;
    history.back();
    return switching;
  });
  expect(during).toBe('street');
  // the street view finishes loading, then Back's target (the globe) follows; the URL agrees with the screen
  await page.waitForFunction(() => (window as any).gt.street.poi?.id === 'louvre', null, { timeout: 60_000 });
  await settled(page, 'globe');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).gt.shell.active.id)).toBe('globe');
  expect(await page.evaluate(() => location.hash)).toBe('');

  // the same by hash: a street view, then straight back to the map
  await page.evaluate(() => (location.hash = '#paris/louvre'));
  await page.waitForFunction(() => (window as any).gt.shell.switching === 'street');
  await page.evaluate(() => (location.hash = '#paris'));
  await settled(page, 'city:paris');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => [(window as any).gt.shell.active.id, location.hash])).toEqual(['city:paris', '#paris']);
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

test('Edinburgh: OpenStreetMap-based map, seven places, street view source', async ({ page }) => {
  await page.goto('/#edinburgh');
  await settled(page, 'city:edinburgh');
  await expect(page.locator('.crumb')).toHaveText('Edinburgh, United Kingdom');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids).toEqual(['edinburgh-castle', 'royal-mile', 'st-giles', 'holyroodhouse', 'arthurs-seat', 'calton-hill', 'national-museum']);
  // one map style only: no switch
  await expect(page.locator('[data-act=style]')).toBeHidden();
  await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.showPoi(c.pins.find((x: any) => x.poi.id === 'edinburgh-castle').poi);
  });
  await expect(page.locator('.info-card h2')).toHaveText('Edinburgh Castle');
  await expect(page.locator('.info-card figcaption')).toContainText('Photo:');
  const hasToken = await page.evaluate(() => (window as any).gt.imagery.mapillary.available);
  const street = page.locator('.info-card button[data-id=street]');
  if (hasToken) await expect(street).toBeEnabled();
  else await expect(street).toBeDisabled();
});

test('Edinburgh street views: five places load, two say there is no imagery', async ({ page }) => {
  await page.goto('/#edinburgh');
  await settled(page, 'city:edinburgh');
  test.skip(!(await page.evaluate(() => (window as any).gt.imagery.mapillary.available)), 'needs VITE_MAPILLARY_TOKEN in .env.local');
  for (const id of ['royal-mile', 'st-giles']) {
    await page.evaluate((i) => {
      const c = (window as any).gt.shell.active;
      c.showPoi(c.pins.find((x: any) => x.poi.id === i).poi);
    }, id);
    await expect(page.locator('.info-card button[data-id=street]')).toHaveText('No 360° imagery here yet');
    await expect(page.locator('.info-card button[data-id=street]')).toBeDisabled();
  }
  const sources: Record<string, string> = {
    'edinburgh-castle': 'Mapillary',
    holyroodhouse: 'Wikimedia Commons',
    'arthurs-seat': 'Mapillary',
    'calton-hill': 'Wikimedia Commons',
    'national-museum': 'Mapillary',
  };
  for (const [id, source] of Object.entries(sources)) {
    await page.evaluate((i) => (location.hash = `#edinburgh/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    const s = await page.evaluate(() => {
      const st = (window as any).gt.street;
      return { source: st.provider.name, pano: st.pano.id, curated: st.poi.pano };
    });
    expect(s.source, id).toBe(source);
    expect(s.pano, id).toBe(s.curated);
    await page.evaluate(() => (location.hash = '#edinburgh'));
    await settled(page, 'city:edinburgh');
  }
});

test('Rome: seven places, six curated Mapillary street views, none at the Roman Forum', async ({ page }) => {
  await page.goto('/#rome');
  await settled(page, 'city:rome');
  await expect(page.locator('.crumb')).toHaveText('Rome, Italy');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids).toEqual(['colosseum', 'roman-forum', 'pantheon', 'trevi-fountain', 'spanish-steps', 'piazza-navona', 'st-peters']);
  await expect(page.locator('[data-act=style]')).toBeHidden();
  test.skip(!(await page.evaluate(() => (window as any).gt.imagery.mapillary.available)), 'needs MAPILLARY_TOKEN in .env.local');
  await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.showPoi(c.pins.find((x: any) => x.poi.id === 'roman-forum').poi);
  });
  await expect(page.locator('.info-card button[data-id=street]')).toHaveText('No 360° imagery here yet');
  for (const id of ['colosseum', 'pantheon', 'trevi-fountain', 'spanish-steps', 'piazza-navona', 'st-peters']) {
    await page.evaluate((i) => (location.hash = `#rome/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    const s = await page.evaluate(() => {
      const st = (window as any).gt.street;
      return { source: st.provider.name, pano: st.pano.id, curated: st.poi.pano };
    });
    expect(s.source, id).toBe('Mapillary');
    expect(s.pano, id).toBe(s.curated);
    await page.evaluate(() => (location.hash = '#rome'));
    await settled(page, 'city:rome');
  }
});

test('Kraków: seven places, four curated Mapillary street views, three without (one has a gallery)', async ({ page }) => {
  await page.goto('/#krakow');
  await settled(page, 'city:krakow');
  await expect(page.locator('.crumb')).toHaveText('Kraków, Poland');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids).toEqual(['main-square', 'st-marys', 'wawel-castle', 'kazimierz', 'barbican', 'collegium-maius', 'schindler-factory']);
  test.skip(!(await page.evaluate(() => (window as any).gt.imagery.mapillary.available)), 'needs MAPILLARY_TOKEN in .env.local');
  for (const id of ['kazimierz', 'collegium-maius', 'schindler-factory']) {
    await page.evaluate((i) => {
      const c = (window as any).gt.shell.active;
      c.showPoi(c.pins.find((x: any) => x.poi.id === i).poi);
    }, id);
    // Schindler's Factory has a 3D photo gallery instead
    if (id === 'schindler-factory') await expect(page.locator('.info-card button[data-id=gallery]'), id).toHaveText('3D photo gallery');
    else await expect(page.locator('.info-card button[data-id=street]'), id).toHaveText('No 360° imagery here yet');
  }
  for (const id of ['main-square', 'st-marys', 'wawel-castle', 'barbican']) {
    await page.evaluate((i) => (location.hash = `#krakow/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    const s = await page.evaluate(() => {
      const st = (window as any).gt.street;
      return { source: st.provider.name, pano: st.pano.id, curated: st.poi.pano };
    });
    expect(s.source, id).toBe('Mapillary');
    expect(s.pano, id).toBe(s.curated);
    await page.evaluate(() => (location.hash = '#krakow'));
    await settled(page, 'city:krakow');
  }
});

test('Nice: seven places on IGN maps, five curated Panoramax street views, two without imagery', async ({ page }) => {
  await page.goto('/#nice');
  await settled(page, 'city:nice');
  await expect(page.locator('.crumb')).toHaveText('Nice, France');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids).toEqual(['promenade-des-anglais', 'negresco', 'place-massena', 'nice-cathedral', 'palais-lascaris', 'castle-hill', 'russian-cathedral']);
  for (const id of ['castle-hill', 'russian-cathedral']) {
    await page.evaluate((i) => {
      const c = (window as any).gt.shell.active;
      c.showPoi(c.pins.find((x: any) => x.poi.id === i).poi);
    }, id);
    await expect(page.locator('.info-card button[data-id=street]'), id).toHaveText('No 360° imagery here yet');
  }
  for (const id of ['promenade-des-anglais', 'negresco', 'place-massena', 'nice-cathedral', 'palais-lascaris']) {
    await page.evaluate((i) => (location.hash = `#nice/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    const s = await page.evaluate(() => {
      const st = (window as any).gt.street;
      return { source: st.provider.name, pano: st.pano.id, curated: st.poi.pano };
    });
    expect(s.source, id).toBe('Panoramax');
    expect(s.pano, id).toBe(s.curated);
    await page.evaluate(() => (location.hash = '#nice'));
    await settled(page, 'city:nice');
  }
});

test('Prague: seven places, six curated Mapillary street views, none on Wenceslas Square', async ({ page }) => {
  await page.goto('/#prague');
  await settled(page, 'city:prague');
  await expect(page.locator('.crumb')).toHaveText('Prague, Czechia');
  const ids: string[] = await page.evaluate(() => (window as any).gt.shell.active.pins.map((p: any) => p.poi.id));
  expect(ids).toEqual(['old-town-square', 'astronomical-clock', 'charles-bridge', 'prague-castle', 'lennon-wall', 'dancing-house', 'wenceslas-square']);
  test.skip(!(await page.evaluate(() => (window as any).gt.imagery.mapillary.available)), 'needs MAPILLARY_TOKEN in .env.local');
  await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.showPoi(c.pins.find((x: any) => x.poi.id === 'wenceslas-square').poi);
  });
  await expect(page.locator('.info-card button[data-id=street]')).toHaveText('No 360° imagery here yet');
  for (const id of ['old-town-square', 'astronomical-clock', 'charles-bridge', 'prague-castle', 'lennon-wall', 'dancing-house']) {
    await page.evaluate((i) => (location.hash = `#prague/${i}`), id);
    await settled(page, 'street');
    await page.waitForFunction((i) => (window as any).gt.street.poi?.id === i && (window as any).gt.street.pano, id, { timeout: 60_000 });
    const s = await page.evaluate(() => {
      const st = (window as any).gt.street;
      return { source: st.provider.name, pano: st.pano.id, curated: st.poi.pano };
    });
    expect(s.source, id).toBe('Mapillary');
    expect(s.pano, id).toBe(s.curated);
    await page.evaluate(() => (location.hash = '#prague'));
    await settled(page, 'city:prague');
  }
});

test('?debug lists other pictures near a place; viewing one and copying its id and facing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/?debug#paris/eiffel-tower');
  await settled(page, 'street');
  await page.waitForFunction(() => (window as any).gt.street.pano, null, { timeout: 60_000 });
  const rows = page.locator('.debug-panel li');
  await expect(rows.nth(2)).toBeVisible({ timeout: 60_000 });
  await expect(rows.first()).toContainText('curated');
  const alt = (await rows.nth(1).locator('.dbg-id').textContent())!;
  await rows.nth(1).locator('.dbg-main').click();
  await page.waitForFunction((id) => (window as any).gt.street.pano?.id === id, alt, { timeout: 60_000 });
  await page.locator('.debug-panel li.current [data-dbg=copy]').click();
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.poi).toBe('paris/eiffel-tower');
  expect(copied.pano).toBe(alt);
  expect(copied.facing).toBeGreaterThanOrEqual(0);
  // off again for this browser
  await page.goto('/?debug=0#paris');
  await settled(page, 'city:paris');
  await expect(page.locator('.debug-panel')).toHaveCount(0);
});

test('a place without street view offers a 3D photo gallery (Schindler’s Factory)', async ({ page }) => {
  await page.goto('/#krakow');
  await settled(page, 'city:krakow');
  await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.showPoi(c.pins.find((x: any) => x.poi.id === 'schindler-factory').poi);
  });
  await page.locator('.info-card button[data-id=gallery]').click();
  await settled(page, 'gallery');
  expect(await page.evaluate(() => location.hash)).toBe('#krakow/schindler-factory/gallery');
  await expect(page.locator('.gallery-count')).toHaveText('1 / 10');
  await expect(page.locator('.gallery-thumbs button')).toHaveCount(10);
  const g = await page.evaluate(() => {
    const s = (window as any).gt.gallery;
    return { depth: !!s.uniforms.depthMap.value?.image?.width, relief: s.uniforms.relief.value };
  });
  expect(g.depth).toBe(true);
  expect(g.relief).toBeGreaterThan(0);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.gallery-count')).toHaveText('2 / 10');
  await page.locator('[data-act=prev]').click();
  await page.locator('[data-act=prev]').click();
  await expect(page.locator('.gallery-count')).toHaveText('10 / 10');
  await page.locator('.gallery-thumbs button').nth(4).click();
  await expect(page.locator('.gallery-count')).toHaveText('5 / 10');
  await expect(page.locator('.street-credit a')).toHaveAttribute('href', /commons\.wikimedia\.org/);
  await page.locator('[data-act=back]').click();
  await settled(page, 'city:krakow');
});

test('street view survives tracker blockers that stop Meta domains (Mapillary goes through /mly)', async ({ page }) => {
  // what Firefox's strict tracking protection or a content blocker does to Mapillary's own hosts
  const direct: string[] = [];
  // match on the host, as blockers do (the proxy's own URLs mention fbcdn.net in their query string)
  await page.route((url) => url.hostname === 'graph.mapillary.com' || /(^|\.)fbcdn\.net$/.test(url.hostname), (route) => {
    direct.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  await page.goto('/#edinburgh');
  await settled(page, 'city:edinburgh');
  test.skip(!(await page.evaluate(() => (window as any).gt.imagery.mapillary.available)), 'needs MAPILLARY_TOKEN in .env.local');
  await page.evaluate(() => (location.hash = '#edinburgh/edinburgh-castle'));
  await settled(page, 'street');
  await page.waitForFunction(() => (window as any).gt.street.pano?.id === '2609995656491712', null, { timeout: 60_000 });
  await expect(page.locator('.toast')).toBeHidden();
  expect(direct, 'the app must not call Meta domains directly').toEqual([]);
  // and the bundle carries no token
  const scripts = await page.evaluate(() => [...document.scripts].map((s) => s.src).filter(Boolean));
  for (const src of scripts) expect(await (await page.request.get(src)).text()).not.toContain('MLY|');
});

test('narration: city intro, place clip continues into street view, pause, and mute that persists', async ({ page }) => {
  const state = () => page.evaluate(() => (window as any).gt.shell.narrator.state);
  const time = () => page.evaluate(() => (window as any).gt.shell.narrator.audio.currentTime as number);
  await page.goto('/#paris');
  await settled(page, 'city:paris');
  await expect.poll(async () => (await state()).clip).toBe('city:paris');
  await expect.poll(async () => (await state()).playing).toBe(true);

  // a place's card plays its clip
  await page.evaluate(() => {
    const c = (window as any).gt.shell.active;
    c.showPoi(c.pins.find((x: any) => x.poi.id === 'eiffel-tower').poi);
  });
  await expect.poll(async () => (await state()).clip).toBe('poi:paris/eiffel-tower');
  await expect.poll(time).toBeGreaterThan(0.5);
  const before = await time();
  // street view continues it rather than starting again
  await page.click('.info-card button[data-id=street]');
  await settled(page, 'street');
  expect((await state()).clip).toBe('poi:paris/eiffel-tower');
  expect(await time()).toBeGreaterThanOrEqual(before);

  // pause and resume from the bottom menu
  await page.click('.audio-controls [data-act=audio-pause]');
  await expect.poll(async () => (await state()).paused).toBe(true);
  await expect(page.locator('.audio-controls [data-act=audio-pause]')).toHaveAttribute('aria-label', 'Play narration');
  await page.click('.audio-controls [data-act=audio-pause]');
  await expect.poll(async () => (await state()).playing).toBe(true);

  // mute carries over to the next scene and the next visit
  await page.click('.audio-controls [data-act=audio-mute]');
  await expect(page.locator('.audio-controls [data-act=audio-mute]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-act=back]');
  await settled(page, 'city:paris');
  expect((await state()).muted).toBe(true);
  // back from street view: the city intro does not replay
  expect((await state()).clip).toBe('poi:paris/eiffel-tower');
  await page.reload();
  await settled(page, 'city:paris');
  expect((await state()).muted).toBe(true);
  await page.click('.audio-controls [data-act=audio-mute]');
  expect((await state()).muted).toBe(false);
});
