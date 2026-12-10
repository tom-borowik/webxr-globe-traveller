// Geographic helpers. Pure maths (no three.js) so Node scripts and unit tests can use them.

const R_EARTH = 6_371_000;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/**
 * Unit-sphere position for lat/lon, matching three.js SphereGeometry's equirectangular UVs:
 * lon 0 → +X, lon -90 → +Z, lon +90 → -Z, north pole → +Y.
 */
export function latLonToXYZ(lat: number, lon: number, radius = 1): [number, number, number] {
  const la = toRad(lat);
  const lo = toRad(lon);
  return [radius * Math.cos(la) * Math.cos(lo), radius * Math.sin(la), -radius * Math.cos(la) * Math.sin(lo)];
}

/** Great-circle distance in metres. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial compass bearing from point 1 to point 2, degrees clockwise from north in [0, 360). */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lon2 - lon1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Bounding box [west, south, east, north] of a circle of `radiusM` metres (small-distance approximation). */
export function bboxAround(lat: number, lon: number, radiusM: number): [number, number, number, number] {
  const dLat = toDeg(radiusM / R_EARTH);
  const dLon = dLat / Math.max(0.01, Math.cos(toRad(lat)));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/**
 * Globe rotation (radians) that turns lat/lon to face +Z: apply `yaw` about Y first, then `pitch`
 * about X (three.js Euler(pitch, yaw, 0, 'XYZ')).
 */
export function facingRotation(lat: number, lon: number): { yaw: number; pitch: number } {
  const [x, , z] = latLonToXYZ(lat, lon);
  return { yaw: -Math.atan2(x, z), pitch: toRad(lat) };
}

/** Smallest signed difference a - b between two angles in radians, in (-π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}
