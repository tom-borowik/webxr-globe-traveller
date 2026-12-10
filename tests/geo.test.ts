import { describe, expect, it } from 'vitest';
import { angleDelta, bearing, bboxAround, facingRotation, haversine, latLonToXYZ } from '../src/geo/coords';
import { latToTileY, lonToTileX, tileRange, toMosaicUV, fitZoom } from '../src/geo/tiles';

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('coords', () => {
  it('matches three.js SphereGeometry UVs', () => {
    const [x0, , z0] = latLonToXYZ(0, 0);
    close(x0, 1);
    close(z0, 0);
    close(latLonToXYZ(0, -90)[2], 1);
    close(latLonToXYZ(0, 90)[2], -1);
    close(latLonToXYZ(90, 0)[1], 1);
  });

  it('measures Paris landmarks', () => {
    // Eiffel Tower → Arc de Triomphe ≈ 1.7 km, roughly north
    const d = haversine(48.85837, 2.294481, 48.873792, 2.295028);
    expect(d).toBeGreaterThan(1650);
    expect(d).toBeLessThan(1750);
    const b = bearing(48.85837, 2.294481, 48.873792, 2.295028);
    expect(b < 5 || b > 355).toBe(true);
    close(bearing(0, 0, 0, 1), 90, 1e-9);
    close(bearing(0, 0, -1, 0), 180, 1e-9);
  });

  it('turns a place to face +Z', () => {
    for (const [lat, lon] of [[48.85, 2.35], [-33.8, 151.2], [40.7, -74]]) {
      const { yaw, pitch } = facingRotation(lat, lon);
      // apply yaw about Y, then pitch about X (Euler XYZ)
      let [x, y, z] = latLonToXYZ(lat, lon);
      [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
      [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
      close(x, 0);
      close(y, 0);
      close(z, 1);
    }
  });

  it('wraps angle differences', () => {
    close(angleDelta(0.1, 2 * Math.PI - 0.1), 0.2);
    close(angleDelta(-3, 3), 2 * Math.PI - 6);
  });

  it('builds a bbox around a point', () => {
    const [w, s, e, n] = bboxAround(48.85, 2.35, 1000);
    expect(haversine(s, 2.35, n, 2.35)).toBeGreaterThan(1990);
    expect(haversine(48.85, w, 48.85, e)).toBeLessThan(2010);
  });
});

describe('tiles', () => {
  it('finds the tile for Paris', () => {
    // z16 slippy-map tile containing the Eiffel Tower
    expect(Math.floor(lonToTileX(2.294481, 16))).toBe(33185);
    expect(Math.floor(latToTileY(48.85837, 16))).toBe(22545);
    expect(Math.floor(lonToTileX(-180, 3))).toBe(0);
    expect(latToTileY(0, 4)).toBeCloseTo(8);
  });

  it('maps lat/lon into the mosaic', () => {
    const bbox: [number, number, number, number] = [2.284, 48.848, 2.361, 48.892];
    const r = tileRange(bbox, 16);
    expect(r.nx).toBe(15);
    expect(r.ny).toBe(13);
    const [u, v] = toMosaicUV(r, 48.85837, 2.294481);
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(0.5);
    expect(v).toBeGreaterThan(0.5);
    expect(v).toBeLessThan(1);
    expect(fitZoom(bbox, 16, 4096)).toBe(16);
    expect(fitZoom(bbox, 16, 2048)).toBe(15);
  });
});
