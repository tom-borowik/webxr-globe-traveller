// Mapillary (https://www.mapillary.com): street-level imagery with worldwide coverage, CC BY-SA 4.0. Needs a
// client access token (free; mapillary.com/dashboard/developers).
// Two ways to reach it:
//  - the app: through the site's own /mly proxy (src/server/mapillary-proxy.ts), so blockers that stop Meta
//    domains don't break street view and the token stays server-side (no token here);
//  - Node scripts (curate-panos): straight to graph.mapillary.com with a token.
// Only type imports here, so Node scripts (scripts/data/curate-panos.mjs) can import this file directly.
import type { PanoMeta, StreetImageryProvider } from './provider';

export const MAPILLARY_API = 'https://graph.mapillary.com';
const FIELDS = [
  'id',
  'geometry',
  'computed_geometry',
  'compass_angle',
  'computed_compass_angle',
  'captured_at',
  'creator',
  'is_pano',
  'camera_type',
  'width',
  'height',
  'thumb_2048_url',
  'thumb_original_url',
].join(',');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Image = any;

const R_EARTH = 6_371_000;
function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** A full equirectangular panorama: flagged as a panorama, spherical/equirectangular camera, about 2:1. */
export function isFull360(img: Image): boolean {
  if (!img?.is_pano) return false;
  const w = Number(img.width);
  const h = Number(img.height);
  if (!w || !h) return false;
  const ratio = w / h;
  const camOk = !img.camera_type || img.camera_type === 'spherical' || img.camera_type === 'equirectangular';
  return camOk && ratio > 1.9 && ratio < 2.1;
}

export function toPanoMeta(img: Image): PanoMeta {
  const g = img.computed_geometry ?? img.geometry;
  const [lon, lat] = g.coordinates;
  return {
    provider: 'mapillary',
    id: String(img.id),
    lat,
    lon,
    // panoramas: the compass direction of the image centre (computed = after Mapillary's reconstruction)
    heading: Number(img.computed_compass_angle ?? img.compass_angle ?? 0),
    // some uploads (e.g. AllWays360's) have no orientation: Mapillary then reports exactly 0 for both
    headingKnown: !(Number(img.computed_compass_angle ?? 0) === 0 && Number(img.compass_angle ?? 0) === 0),
    is360: isFull360(img),
    width: Number(img.width) || 0,
    height: Number(img.height) || 0,
    urls: { preview: img.thumb_2048_url, full: img.thumb_original_url ?? img.thumb_2048_url },
    licence: 'CC-BY-SA-4.0',
    author: img.creator?.username || 'Mapillary contributor',
    capturedAt: img.captured_at ? new Date(Number(img.captured_at)).toISOString() : '',
    pageUrl: `https://www.mapillary.com/app/?pKey=${img.id}&focus=photo`,
  };
}

export class MapillaryProvider implements StreetImageryProvider {
  readonly name = 'Mapillary';
  private token: string;
  private api: string;
  private enabled: boolean;
  private fetchFn: typeof fetch;
  /**
   * Direct: { token } (api defaults to graph.mapillary.com). Through the site's proxy: { api: '/mly/api',
   * enabled } — the proxy holds the token; `enabled` says whether the site was built with one.
   * No parameter properties: Node's type stripping (used by the curate script) can't handle them.
   */
  constructor({ token, api = MAPILLARY_API, enabled, fetchFn = (...a) => fetch(...a) }: { token?: string; api?: string; enabled?: boolean; fetchFn?: typeof fetch } = {}) {
    this.token = token ?? '';
    this.api = api;
    this.enabled = enabled ?? !!this.token;
    this.fetchFn = fetchFn;
  }

  get available(): boolean {
    return this.enabled;
  }

  private async request(path: string, params: Record<string, string>): Promise<any> {
    if (!this.enabled) throw new Error('Street view here needs a Mapillary access token');
    // token as a query parameter: an Authorization header would need a CORS preflight per request
    const q = new URLSearchParams({ ...(this.token ? { access_token: this.token } : {}), fields: FIELDS, ...params }).toString();
    let r: Response;
    try {
      r = await this.fetchFn(`${this.api}/${path}?${q}`);
    } catch {
      throw new Error('Could not reach the street imagery service (Mapillary). Check the connection.');
    }
    if (!r.ok) throw new Error(`Street imagery service (Mapillary) answered ${r.status}`);
    return r.json();
  }

  async findNear(lat: number, lon: number, radiusM: number, { only360 = true, limit = 100 } = {}): Promise<PanoMeta[]> {
    const dLat = (radiusM / R_EARTH) * (180 / Math.PI);
    const dLon = dLat / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(6)).join(',');
    const j = await this.request('images', { bbox, limit: String(limit), ...(only360 ? { is_pano: 'true' } : {}) });
    return ((j.data ?? []) as Image[])
      .filter((i) => (i.computed_geometry ?? i.geometry)?.type === 'Point' && i.thumb_2048_url)
      .map(toPanoMeta)
      .filter((m) => !only360 || m.is360)
      .map((m) => ({ m, d: distanceM(lat, lon, m.lat, m.lon) }))
      .filter((x) => x.d <= radiusM)
      .sort((a, b) => a.d - b.d)
      .map((x) => x.m);
  }

  async get(id: string): Promise<PanoMeta | null> {
    const img = await this.request(encodeURIComponent(id), {});
    return img?.id ? toPanoMeta(img) : null;
  }
}
