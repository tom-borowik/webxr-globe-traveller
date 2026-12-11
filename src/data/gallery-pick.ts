// Picks a place's photo gallery from its Wikimedia Commons category (pure; unit-tested, and run by
// scripts/data/fetch-gallery.mjs through Node's type stripping: keep imports type-only).

export interface GalleryCandidate {
  /** Commons file name without "File:". */
  file: string;
  width: number;
  height: number;
  mime: string;
  licence: string;
  /** ISO-ish date the photo was taken, when known. */
  date?: string;
}

export const GALLERY_SIZE = 10;
const MIN_LONG_SIDE = 1600;
const MAX_PER_SERIES = 2;
const MAX_PORTRAIT = 3;

/**
 * Names that are rarely a photo of the place (documents, plaques, maps, film stills, edits…), and close-ups
 * of Nazi insignia in history museums: fine to show with context, so only by hand (gallery.files), never auto.
 */
const SKIP = /plaque|\bmap\b|logo|\bsign\b|propaganda|still from|scan|model of|poster|document|ticket|sepia|edit\)|collage|diagram|swastika|\bnazi\b|\bSS\b|schutzstaffel/i;
/** Licences that allow reuse with attribution (no NC/ND). */
const OPEN = /^(cc[ -]?by(-sa)?\b(?!.*\b(nc|nd)\b)|cc0|public domain|pd\b|copyrighted free use)/i;

/** Same photographer's numbered run ("IMG 7563", "BugWarp 01", "(2)") shares a key. */
export function seriesKey(file: string): string {
  return file
    .replace(/\.[a-z]+$/i, '')
    .toLowerCase()
    .replace(/\(\d+\)/g, '')
    .replace(/\d+/g, '#')
    .replace(/[^a-z#]+/g, ' ')
    .trim();
}

function year(c: GalleryCandidate): number {
  const m = /(19|20)\d\d/.exec(c.date ?? '') ?? /(19[5-9]\d|20[0-3]\d)/.exec(c.file);
  return m ? Number(m[0]) : 2010;
}

export function usable(c: GalleryCandidate): boolean {
  const long = Math.max(c.width, c.height);
  const aspect = c.width / c.height;
  return c.mime === 'image/jpeg' && long >= MIN_LONG_SIDE && aspect > 0.5 && aspect < 2.4 && OPEN.test(c.licence.trim()) && !SKIP.test(c.file);
}

/** Higher is better: newer, then sharper, landscape a little preferred (fills the viewer). */
export function score(c: GalleryCandidate): number {
  const mp = (c.width * c.height) / 1e6;
  return year(c) + Math.min(mp, 24) / 8 + (c.width >= c.height ? 0.75 : 0);
}

/**
 * The gallery: `override` (file names, in order) when given, else the best usable candidates, at most
 * two from one numbered series and three portrait ones.
 */
export function pickGallery(cands: GalleryCandidate[], override?: string[], size = GALLERY_SIZE): GalleryCandidate[] {
  if (override?.length) {
    const byFile = new Map(cands.map((c) => [c.file, c]));
    return override.map((f) => byFile.get(f)).filter((c): c is GalleryCandidate => !!c);
  }
  const out: GalleryCandidate[] = [];
  const series = new Map<string, number>();
  let portrait = 0;
  for (const c of cands.filter(usable).sort((a, b) => score(b) - score(a) || a.file.localeCompare(b.file))) {
    const k = seriesKey(c.file);
    if ((series.get(k) ?? 0) >= MAX_PER_SERIES) continue;
    const isPortrait = c.height > c.width;
    if (isPortrait && portrait >= MAX_PORTRAIT) continue;
    series.set(k, (series.get(k) ?? 0) + 1);
    if (isPortrait) portrait++;
    out.push(c);
    if (out.length >= size) break;
  }
  return out;
}
