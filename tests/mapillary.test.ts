// Mapillary provider against a hand-written fixture in the API v4 shape (graph.mapillary.com/images).
// Not recorded from the live API (no token at the time of writing): re-check against real responses once
// MAPILLARY_TOKEN is set (npm run data:panos edinburgh-castle).
import { describe, expect, it } from 'vitest';
import { isFull360, MapillaryProvider, toPanoMeta } from '../src/imagery/mapillary';

const pano = {
  id: '1234567890',
  geometry: { type: 'Point', coordinates: [-3.1976, 55.94895] },
  computed_geometry: { type: 'Point', coordinates: [-3.19761, 55.94896] },
  compass_angle: 250,
  computed_compass_angle: 252.5,
  captured_at: 1688200000000,
  creator: { username: 'edi-mapper', id: '42' },
  is_pano: true,
  camera_type: 'spherical',
  width: 5760,
  height: 2880,
  thumb_2048_url: 'https://scontent.example.fbcdn.net/t/2048.jpg',
  thumb_original_url: 'https://scontent.example.fbcdn.net/t/original.jpg',
};
const flat = { ...pano, id: '2', is_pano: false, camera_type: 'perspective', width: 4000, height: 3000 };
const partial = { ...pano, id: '3', width: 8000, height: 2000 }; // a pano strip, not a full sphere

describe('Mapillary', () => {
  it('keeps full spheres only', () => {
    expect(isFull360(pano)).toBe(true);
    expect(isFull360(flat)).toBe(false);
    expect(isFull360(partial)).toBe(false);
  });

  it('reads metadata, preferring computed values', () => {
    const m = toPanoMeta(pano);
    expect(m.lat).toBe(55.94896);
    expect(m.lon).toBe(-3.19761);
    expect(m.heading).toBe(252.5);
    expect(m.author).toBe('edi-mapper');
    expect(m.licence).toBe('CC-BY-SA-4.0');
    expect(m.urls.preview).toMatch(/2048/);
    expect(m.urls.full).toMatch(/original/);
    expect(m.capturedAt.slice(0, 4)).toBe('2023');
  });

  it('is unavailable without a token and says so', async () => {
    const px = new MapillaryProvider({});
    expect(px.available).toBe(false);
    await expect(px.findNear(55.9, -3.2, 50)).rejects.toThrow(/token/);
  });

  it('searches a bbox for panoramas with the token as a query parameter', async () => {
    let url = '';
    const fake = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ data: [flat, partial, pano] }));
    }) as unknown as typeof fetch;
    const px = new MapillaryProvider({ token: 'MLY|test', api: 'https://example.test', fetchFn: fake });
    const near = await px.findNear(55.94895, -3.1976, 50);
    const q = new URL(url).searchParams;
    expect(url).toMatch(/^https:\/\/example\.test\/images\?/);
    expect(q.get('access_token')).toBe('MLY|test');
    expect(q.get('is_pano')).toBe('true');
    expect(q.get('bbox')!.split(',').length).toBe(4);
    expect(near.map((m) => m.id)).toEqual(['1234567890']);
  });
});

describe('Mapillary through the site proxy', () => {
  it('sends no token and is enabled by the build flag', async () => {
    let url = '';
    const fake = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ data: [pano] }));
    }) as unknown as typeof fetch;
    const px = new MapillaryProvider({ api: 'https://site.test/mly/api', enabled: true, fetchFn: fake });
    expect(px.available).toBe(true);
    await px.findNear(55.94895, -3.1976, 50);
    expect(url).toMatch(/^https:\/\/site\.test\/mly\/api\/images\?/);
    expect(new URL(url).searchParams.has('access_token')).toBe(false);
  });

  it('explains an unreachable service instead of a bare NetworkError', async () => {
    const down = (async () => {
      throw new TypeError('NetworkError when attempting to fetch resource.');
    }) as unknown as typeof fetch;
    const px = new MapillaryProvider({ api: '/mly/api', enabled: true, fetchFn: down });
    await expect(px.get('1')).rejects.toThrow(/Could not reach the street imagery service/);
  });
});
