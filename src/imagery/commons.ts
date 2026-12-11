// Wikimedia Commons: single curated 360° panoramas (files using the Pano360 template), for places no
// street-imagery service covers (Calton Hill and Salisbury Crags in Edinburgh). No key; licences per file.
// Commons has no reliable heading metadata, so the POI gives one (`panoHeading` in destinations.json).
// Only type imports here, so Node scripts can import this file directly.
import type { PanoMeta, StreetImageryProvider } from './provider';

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
/**
 * Originals are huge (Calton Hill: 12750×6375, 65 MB): use Wikimedia's standard thumbnail widths instead,
 * 1920 px for the first view and 3840 px as "full resolution" (a few MB). Only these standard widths are
 * reliably rendered on demand.
 */
const PREVIEW_W = 1920;
const FULL_W = 3840;

/** "2021-10-20 14:03", "2021:10:20", "20 October 2021" → ISO date; '' when there's no clear date. */
export function commonsDate(raw: string): string {
  const iso = /(\d{4})[-:](\d{2})[-:](\d{2})/.exec(raw);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // "Taken on 20 October 2021, 10:03:06": pick out the date itself
  const dmy = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(raw);
  if (dmy) {
    const t = Date.parse(`${dmy[1]} ${dmy[2]} ${dmy[3]} 12:00 UTC`);
    if (!Number.isNaN(t)) return new Date(t).toISOString().slice(0, 10);
  }
  if (!/\b\d{4}\b/.test(raw)) return '';
  const t = Date.parse(raw);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

const strip = (html: string | undefined) => (html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/* eslint-disable @typescript-eslint/no-explicit-any */
export function toPanoMeta(file: string, page: any): PanoMeta | null {
  const ii = page?.imageinfo?.[0];
  if (!ii) return null;
  const m = ii.extmetadata ?? {};
  const c = page.coordinates?.[0] ?? {};
  const w = Number(ii.width) || 0;
  const h = Number(ii.height) || 0;
  // thumbnails, never the original (see FULL_W); smaller originals are used as they are
  const full: string = w > FULL_W && ii.thumburl ? ii.thumburl : ii.url;
  const preview = w > PREVIEW_W && ii.thumburl ? ii.thumburl.replace(`/${FULL_W}px-`, `/${PREVIEW_W}px-`) : ii.url;
  const fw = w > FULL_W ? FULL_W : w;
  return {
    provider: 'commons',
    id: file,
    lat: Number(c.lat ?? m.GPSLatitude?.value ?? 0),
    lon: Number(c.lon ?? m.GPSLongitude?.value ?? 0),
    heading: 0,
    headingKnown: false,
    is360: !!h && w / h > 1.9 && w / h < 2.1,
    // size of what "full" downloads (decoding uses it), not of the original
    width: fw,
    height: w ? Math.round((h * fw) / w) : 0,
    urls: { preview, full },
    licence: strip(m.LicenseShortName?.value) || 'see source',
    author: strip(m.Artist?.value) || 'Wikimedia Commons contributor',
    capturedAt: commonsDate(strip(m.DateTimeOriginal?.value)),
    pageUrl: ii.descriptionurl,
  };
}

export class CommonsProvider implements StreetImageryProvider {
  readonly name = 'Wikimedia Commons';
  readonly available = true;
  private fetchFn: typeof fetch;
  constructor(fetchFn: typeof fetch = (...a) => fetch(...a)) {
    this.fetchFn = fetchFn;
  }

  /** Curated files only: there is no useful "nearby" search (and no hops between Commons spheres). */
  async findNear(): Promise<PanoMeta[]> {
    return [];
  }

  /** @param id a Commons file name, e.g. "Calton Hill north panosphere 20211020.jpg" */
  async get(id: string): Promise<PanoMeta | null> {
    const q = new URLSearchParams({
      action: 'query',
      format: 'json',
      origin: '*', // anonymous CORS
      prop: 'imageinfo|coordinates',
      iiprop: 'url|size|extmetadata',
      iiurlwidth: String(FULL_W),
      titles: `File:${id}`,
    });
    const r = await this.fetchFn(`${COMMONS_API}?${q}`);
    if (!r.ok) throw new Error(`Commons request failed: ${r.status}`);
    const j = await r.json();
    const page = Object.values(j.query?.pages ?? {})[0];
    return toPanoMeta(id, page);
  }
}
