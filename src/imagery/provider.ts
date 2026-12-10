// Street-level imagery behind one interface, so other sources (e.g. Mapillary for coverage outside
// France) can be added next to Panoramax without touching the scenes.

export interface PanoMeta {
  provider: string;
  id: string;
  lat: number;
  lon: number;
  /** Compass heading of the image centre, degrees clockwise from north. */
  heading: number;
  /** Full 360° × 180° equirectangular panorama. */
  is360: boolean;
  width: number;
  height: number;
  urls: { preview: string; full: string };
  licence: string;
  author: string;
  capturedAt: string;
  /** Page where a person can see the picture at its source (attribution link). */
  pageUrl: string;
}

export interface StreetImageryProvider {
  readonly name: string;
  /** Pictures within `radiusM` metres, nearest first. With `only360` (default true) only full panoramas. */
  findNear(lat: number, lon: number, radiusM: number, opts?: { only360?: boolean; limit?: number }): Promise<PanoMeta[]>;
  get(id: string): Promise<PanoMeta | null>;
}
