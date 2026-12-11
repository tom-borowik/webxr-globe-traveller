// Typed access to the bundled destination data and the Wikipedia summaries baked at build time
// (scripts/data/fetch-poi-info.mjs).
import raw from './destinations.json';
import info from './poi-info.json';

export type ImagerySource = 'panoramax' | 'mapillary' | 'commons';

export interface POI {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  wikipedia?: string;
  wikidata?: string;
  /** Where to stand for street view when no curated picture is set. */
  viewpoint?: { lat: number; lon: number };
  /** Curated street imagery picture id (Panoramax). */
  pano?: string;
  /**
   * Compass direction to face on entering street view: always on the curated `pano`, and on any picture
   * standing on the place itself (within 25 m, e.g. along an avenue). Otherwise the view faces the place.
   */
  facing?: number;
  /** Street imagery source for this place, overriding the destination's (e.g. a Commons panorama). */
  imagery?: ImagerySource;
  /** Compass heading of the curated panorama's centre, when its source has none (Commons) or a wrong one. */
  panoHeading?: number;
  /** false: no open 360° imagery exists here (the card says so instead of offering street view). */
  streetView?: boolean;
  /**
   * A 3D photo gallery baked by `npm run gallery -- <dest>/<poi>` into public/gallery/<dest>-<poi>/:
   * Commons photos with depth maps. `category` overrides the Wikidata item's Commons category;
   * `files` (Commons file names, in order) overrides the automatic pick (see the ?debug panel).
   */
  gallery?: { category?: string; files?: string[] };
}

export interface MapConfig {
  /** Map styles offered, first shown first (keys of MAP_PROVIDERS). One style hides the switch. */
  styles: string[];
  zoom: number;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
}

export interface Destination {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  status: 'available' | 'coming-soon';
  wikipedia?: string;
  map?: MapConfig;
  /** Street imagery source; default Panoramax (France). */
  imagery?: ImagerySource;
  pois?: POI[];
}

export interface WikiSummary {
  title: string;
  description: string;
  extract: string;
  /** Always a Wikimedia Commons image (scripts/data/fetch-poi-info.mjs), with its credit. */
  thumbnail: { src: string; width: number; height: number; credit: { artist: string; licence: string; url: string } } | null;
  url: string;
}

export const DESTINATIONS = raw.destinations as Destination[];
const PAGES = (info as { pages: Record<string, WikiSummary> }).pages;

export function destination(id: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.id === id);
}

/** Card image fields for a summary: portrait photos (a tower) are shown whole rather than cropped. */
export function cardImage(w: WikiSummary | null): { thumbnail?: string; thumbnailFit?: 'cover' | 'contain'; imageCredit?: { label: string; url: string } } {
  const t = w?.thumbnail;
  if (!t) return {};
  return {
    thumbnail: t.src,
    thumbnailFit: t.height > t.width * 1.15 ? 'contain' : 'cover',
    imageCredit: { label: `${t.credit.artist} · ${t.credit.licence}`, url: t.credit.url },
  };
}

export function wiki(title?: string): WikiSummary | null {
  return (title && PAGES[title]) || null;
}
