import { describe, expect, it } from 'vitest';
import { dirHeading, headingDir, rotationFacing, rotationKeepingNorth, spreadNeighbours, worldHeadingOf } from '../src/scenes/street/orientation';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(((a - b + 540) % 360) - 180)).toBeLessThan(eps);

describe('pano orientation', () => {
  it('aligns compass and world when R = 270 - A', () => {
    for (const c of [0, 55, 180, 301]) close(worldHeadingOf(c, 55, 270 - 55), c);
    // R = 270: the picture centre looks along -Z
    close(worldHeadingOf(55, 55, 270), 0);
  });

  it('faces the POI where the user looks', () => {
    for (const [B, A, hw] of [[313, 55, 0], [120, 301, 90], [0, 0, 200]]) {
      close(worldHeadingOf(B, A, rotationFacing(B, A, hw)), hw);
    }
  });

  it('keeps north fixed when hopping between pictures', () => {
    const R1 = rotationFacing(10, 55, 30);
    const R2 = rotationKeepingNorth(R1, 55, 140);
    for (const c of [0, 90, 233]) close(worldHeadingOf(c, 55, R1), worldHeadingOf(c, 140, R2));
  });

  it('converts headings and directions', () => {
    const [x, z] = headingDir(90);
    expect(x).toBeCloseTo(1);
    expect(z).toBeCloseTo(0);
    close(dirHeading(0, -1), 0);
    close(dirHeading(-1, 0), 270);
  });

  it('spreads neighbours over directions', () => {
    const picks = spreadNeighbours([
      { bearing: 2, distance: 5 },
      { bearing: 10, distance: 3 },
      { bearing: 358, distance: 4 },
      { bearing: 90, distance: 1 }, // too close: same spot
      { bearing: 95, distance: 8 },
      { bearing: 180, distance: 20 },
    ]);
    expect(picks.map((p) => p.bearing)).toEqual([10, 95, 180]);
  });
});
