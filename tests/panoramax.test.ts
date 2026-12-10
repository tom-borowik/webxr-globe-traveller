import { describe, expect, it } from 'vitest';
import fixture from './fixtures/panoramax-search.json';
import { isFull360, PanoramaxProvider, toPanoMeta } from '../src/imagery/panoramax';

const byId = (id: string) => fixture.features.find((f) => f.id.startsWith(id))!;

describe('Panoramax', () => {
  it('keeps full equirectangular panoramas only', () => {
    expect(isFull360(byId('530f6b3d'))).toBe(true); // GoPro Max 5760×2880
    expect(isFull360(byId('a2a3d073'))).toBe(false); // phone photo, 76°
    expect(isFull360(byId('b59a8f0e'))).toBe(false); // cylindrical 15423×2500
  });

  it('rejects a declared 360° picture that is not 2:1', () => {
    const f = structuredClone(byId('530f6b3d'));
    f.properties['pers:interior_orientation'].sensor_array_dimensions = [15423, 2500];
    expect(isFull360(f)).toBe(false);
  });

  it('reads metadata', () => {
    const m = toPanoMeta(byId('530f6b3d'));
    expect(m.heading).toBe(143);
    expect(m.is360).toBe(true);
    expect(m.licence).toBe('CC-BY-SA-4.0');
    expect(m.author).toBe('AlbaireN');
    expect(m.urls.preview).toMatch(/sd\.jpg$/);
    expect(m.urls.full).toMatch(/\.jpg$/);
  });

  it('searches a bbox and sorts 360° results by distance', async () => {
    let url = '';
    const fake = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify(fixture));
    }) as unknown as typeof fetch;
    const px = new PanoramaxProvider('https://example.test/api', fake);
    const near = await px.findNear(48.8735, 2.2941, 50);
    expect(url).toMatch(/^https:\/\/example\.test\/api\/search\?bbox=/);
    expect(near.map((m) => m.id.slice(0, 8))).toEqual(['530f6b3d']);
    const all = await px.findNear(48.8735, 2.2941, 50_000, { only360: false });
    expect(all.length).toBe(3);
  });
});
