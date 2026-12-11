// Panoramax (https://panoramax.fr): the open, federated street-level imagery commons. No API key; STAC API.
// Only type imports here, so Node scripts (scripts/data/curate-panos.mjs) can import this file directly.
import type { PanoMeta, StreetImageryProvider } from './provider';

export const PANORAMAX_API = 'https://api.panoramax.xyz/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Feature = any;

const R_EARTH = 6_371_000;
function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Pixel size of a picture, from its camera metadata or EXIF. */
function sizeOf(f: Feature): [number, number] {
  const p = f.properties ?? {};
  const dims = p['pers:interior_orientation']?.sensor_array_dimensions;
  if (Array.isArray(dims) && dims.length === 2) return [Number(dims[0]), Number(dims[1])];
  const ex = p.exif ?? {};
  const w = Number(ex['Exif.Photo.PixelXDimension'] ?? ex['Exif.Image.ImageWidth'] ?? 0);
  const h = Number(ex['Exif.Photo.PixelYDimension'] ?? ex['Exif.Image.ImageLength'] ?? 0);
  return [w, h];
}

/**
 * A full equirectangular panorama: declared 360° (field of view or GPano projection) AND about 2:1, which
 * drops cylindrical strips (e.g. 15423×2500 at the Louvre) that would be stretched over the poles.
 */
export function isFull360(f: Feature): boolean {
  const p = f.properties ?? {};
  const fov = p['pers:interior_orientation']?.field_of_view;
  const proj = p.exif?.['Xmp.GPano.ProjectionType'];
  const declared = fov === 360 || proj === 'equirectangular';
  if (!declared) return false;
  const [w, h] = sizeOf(f);
  if (!w || !h) return proj === 'equirectangular';
  const ratio = w / h;
  return ratio > 1.9 && ratio < 2.1;
}

export function toPanoMeta(f: Feature): PanoMeta {
  const p = f.properties ?? {};
  const [w, h] = sizeOf(f);
  const [lon, lat] = f.geometry.coordinates;
  return {
    provider: 'panoramax',
    id: f.id,
    lat,
    lon,
    heading: Number(p['view:azimuth'] ?? 0),
    is360: isFull360(f),
    width: w,
    height: h,
    urls: { preview: f.assets?.sd?.href ?? f.assets?.thumb?.href, full: f.assets?.hd?.href ?? f.assets?.sd?.href },
    licence: p.license ?? 'unknown',
    author: (f.providers ?? []).map((x: { name: string }) => x.name).join(', ') || 'Panoramax contributor',
    capturedAt: p.datetime ?? '',
    pageUrl: `https://api.panoramax.xyz/#focus=pic&pic=${f.id}`,
  };
}

export class PanoramaxProvider implements StreetImageryProvider {
  readonly name = 'Panoramax';
  readonly available = true;
  private api: string;
  private fetchFn: typeof fetch;
  // No parameter properties: Node's type stripping (used by the curate script) can't handle them.
  constructor(api = PANORAMAX_API, fetchFn: typeof fetch = (...a) => fetch(...a)) {
    this.api = api;
    this.fetchFn = fetchFn;
  }

  private async search(params: Record<string, string>): Promise<Feature[]> {
    const q = new URLSearchParams(params).toString();
    const r = await this.fetchFn(`${this.api}/search?${q}`, { headers: { Accept: 'application/geo+json' } });
    if (!r.ok) throw new Error(`Panoramax search failed: ${r.status}`);
    const j = await r.json();
    return (j.features ?? []).filter((f: Feature) => f?.geometry?.type === 'Point' && f.assets && (f.properties?.['geovisio:status'] ?? 'ready') === 'ready');
  }

  async findNear(lat: number, lon: number, radiusM: number, { only360 = true, limit = 100 } = {}): Promise<PanoMeta[]> {
    const dLat = (radiusM / R_EARTH) * (180 / Math.PI);
    const dLon = dLat / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(6)).join(',');
    const features = await this.search({ bbox, limit: String(limit) });
    return features
      .map(toPanoMeta)
      .filter((m) => (!only360 || m.is360) && m.urls.preview && m.urls.full)
      .map((m) => ({ m, d: distanceM(lat, lon, m.lat, m.lon) }))
      .filter((x) => x.d <= radiusM)
      .sort((a, b) => a.d - b.d)
      .map((x) => x.m);
  }

  async get(id: string): Promise<PanoMeta | null> {
    const [f] = await this.search({ ids: id });
    return f ? toPanoMeta(f) : null;
  }
}
