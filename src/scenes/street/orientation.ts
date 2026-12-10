// Pure maths for orienting an equirectangular panorama in the world (unit-tested).
//
// World headings: degrees clockwise from the scene's "north" (-Z); direction (sin h, 0, -cos h).
// The pano sphere is an inverted SphereGeometry (scale x -1). Unrotated, image column u sits at world
// heading 90 + 360u (u = 0 → +X, 0.5 → -X); rotating the sphere by R° about +Y (counter-clockwise from
// above) lowers every heading by R. A picture's centre column (u = 0.5) looks along its compass heading A.

const norm = (d: number) => ((d % 360) + 360) % 360;

/** World heading where compass bearing `c` of the picture appears, for sphere rotation `R`. */
export function worldHeadingOf(c: number, A: number, R: number): number {
  return norm(270 - R + (c - A));
}

/** Sphere rotation that shows compass bearing `B` at world heading `hw` (e.g. where the user looks). */
export function rotationFacing(B: number, A: number, hw: number): number {
  return norm(270 + B - A - hw);
}

/** Rotation for the next picture that keeps compass directions where they were in the world. */
export function rotationKeepingNorth(Rold: number, Aold: number, Anew: number): number {
  return norm(Rold + Aold - Anew);
}

/** Unit direction (x, z) of a world heading. */
export function headingDir(h: number): [number, number] {
  const r = (h * Math.PI) / 180;
  return [Math.sin(r), -Math.cos(r)];
}

/** Heading (degrees) of a world direction. */
export function dirHeading(x: number, z: number): number {
  return norm((Math.atan2(x, -z) * 180) / Math.PI);
}

/** Pick up to `max` neighbours, the nearest in each `sector`° slice of bearing, skipping near-duplicates. */
export function spreadNeighbours<T extends { bearing: number; distance: number }>(items: T[], sector = 45, minDist = 2.5, max = 8): T[] {
  const best = new Map<number, T>();
  for (const it of items) {
    if (it.distance < minDist) continue;
    const k = Math.floor(norm(it.bearing + sector / 2) / sector);
    const cur = best.get(k);
    if (!cur || it.distance < cur.distance) best.set(k, it);
  }
  return [...best.values()].sort((a, b) => a.bearing - b.bearing).slice(0, max);
}
