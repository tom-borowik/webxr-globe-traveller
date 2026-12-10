// Typed access to the bundled destination data and the Wikipedia summaries baked at build time
// (scripts/data/fetch-poi-info.mjs).
import raw from './destinations.json';
import info from './poi-info.json';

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
  /** Compass direction to face in street view when standing on the place itself (e.g. along an avenue). */
  facing?: number;
}

export interface MapConfig {
  provider: string;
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
