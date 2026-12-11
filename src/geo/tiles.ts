// Web Mercator ("slippy map") tile maths and a mosaic builder that stitches tiles into one canvas.

export interface MapTileProvider {
  id: string;
  label: string;
  attribution: string;
  kind: 'tiles';
  url(z: number, x: number, y: number): string;
}

/** A map rendered at build time (scripts/data/bake-map.mjs): public/maps/<destination>-<style>.jpg + .json. */
export interface BakedMapProvider {
  id: string;
  label: string;
  attribution: string;
  kind: 'baked';
  style: string;
}

export type MapProvider = MapTileProvider | BakedMapProvider;

/** Where lat/lon falls on a map image, as fractions (0..1) of its width and height (v down = south). */
export type MapProjection = (lat: number, lon: number) => [number, number];

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** Projection for a Web Mercator image covering exactly bbox [west, south, east, north]. */
export function bboxProjection([w, s, e, n]: [number, number, number, number]): MapProjection {
  return (lat, lon) => [(lon - w) / (e - w), (mercY(n) - mercY(lat)) / (mercY(n) - mercY(s))];
}

const ign = (layer: string, format: string) => (z: number, x: number, y: number) =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=${encodeURIComponent(format)}`;

/**
 * - IGN Géoplateforme (France only): aerial photos and Plan IGN as live tiles, open licence Etalab 2.0, no key.
 * - OpenStreetMap (anywhere), baked: OpenFreeMap vector tiles rendered once at build time. Live OSM raster
 *   tiles aren't an option for a distributed app: tile.openstreetmap.org's policy forbids it and CARTO's
 *   basemaps now return an "API key required" placeholder.
 */
export const MAP_PROVIDERS: Record<string, MapProvider> = {
  'osm-liberty': { id: 'osm-liberty', label: 'Map', kind: 'baked', style: 'liberty', attribution: '© OpenStreetMap contributors · OpenFreeMap' },
  'ign-ortho': { id: 'ign-ortho', label: 'Aerial', kind: 'tiles', attribution: 'IGN orthophotos · Etalab 2.0', url: ign('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg') },
  'ign-plan': { id: 'ign-plan', label: 'Map', kind: 'tiles', attribution: 'Plan IGN · Etalab 2.0', url: ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png') },
};

export const TILE = 256;

/** Fractional tile x for a longitude. */
export function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}

/** Fractional tile y for a latitude. */
export function latToTileY(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

export interface TileRange {
  z: number;
  x0: number;
  y0: number;
  nx: number;
  ny: number;
}

/** Whole tiles covering a bbox [west, south, east, north]. */
export function tileRange(bbox: [number, number, number, number], z: number): TileRange {
  const [w, s, e, n] = bbox;
  const x0 = Math.floor(lonToTileX(w, z));
  const x1 = Math.floor(lonToTileX(e, z));
  const y0 = Math.floor(latToTileY(n, z));
  const y1 = Math.floor(latToTileY(s, z));
  return { z, x0, y0, nx: x1 - x0 + 1, ny: y1 - y0 + 1 };
}

/** Position of lat/lon in the mosaic as fractions (0..1) of its width and height (v down = south). */
export function toMosaicUV(r: TileRange, lat: number, lon: number): [number, number] {
  return [(lonToTileX(lon, r.z) - r.x0) / r.nx, (latToTileY(lat, r.z) - r.y0) / r.ny];
}

/** Largest zoom (≤ z) whose mosaic fits in maxPx on both sides. */
export function fitZoom(bbox: [number, number, number, number], z: number, maxPx: number): number {
  while (z > 1) {
    const r = tileRange(bbox, z);
    if (r.nx * TILE <= maxPx && r.ny * TILE <= maxPx) return z;
    z--;
  }
  return z;
}

/** Load every tile of a range into one canvas. Missing tiles stay blank. */
export async function buildMosaic(
  provider: MapTileProvider,
  range: TileRange,
  onProgress?: (f: number) => void,
  concurrency = 8,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = range.nx * TILE;
  canvas.height = range.ny * TILE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b2a3d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const jobs: [number, number][] = [];
  for (let j = 0; j < range.ny; j++) for (let i = 0; i < range.nx; i++) jobs.push([i, j]);
  let done = 0;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [i, j] = job;
      try {
        const r = await fetch(provider.url(range.z, range.x0 + i, range.y0 + j), { mode: 'cors' });
        if (r.ok) {
          const bmp = await createImageBitmap(await r.blob());
          ctx.drawImage(bmp, i * TILE, j * TILE);
          bmp.close();
        }
      } catch {
        /* leave blank */
      }
      onProgress?.(++done / (range.nx * range.ny));
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return canvas;
}
