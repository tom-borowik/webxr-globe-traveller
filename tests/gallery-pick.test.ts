import { describe, expect, it } from 'vitest';
import { pickGallery, seriesKey, usable, type GalleryCandidate } from '../src/data/gallery-pick';

const c = (file: string, o: Partial<GalleryCandidate> = {}): GalleryCandidate => ({ file, width: 4000, height: 3000, mime: 'image/jpeg', licence: 'CC BY-SA 4.0', ...o });

describe('gallery pick', () => {
  it('keeps open-licence JPEG photos of a useful size and shape', () => {
    expect(usable(c('Factory 2019.jpg'))).toBe(true);
    expect(usable(c('Factory.png', { mime: 'image/png' }))).toBe(false);
    expect(usable(c('Small.jpg', { width: 1200, height: 900 }))).toBe(false);
    expect(usable(c('Panorama.jpg', { width: 10406, height: 3772 }))).toBe(false);
    expect(usable(c('NC.jpg', { licence: 'CC BY-NC-SA 2.0' }))).toBe(false);
    expect(usable(c('PD.jpg', { licence: 'Public domain' }))).toBe(true);
    expect(usable(c('Zero.jpg', { licence: 'CC0' }))).toBe(true);
  });

  it('skips plaques, maps, film stills and edits', () => {
    for (const f of ['Commemorative plaque at the gate.jpg', 'Map of Kraków Ghetto walls.jpg', "Still from Schindler's List.jpg", 'Factory (sepia edit).jpg', 'Exhibition. Black SS Schutzstaffel peaked cap 2015.jpg', 'Nazi swastika tiles on floor.jpg'])
      expect(usable(c(f)), f).toBe(false);
  });

  it('groups numbered runs into one series', () => {
    expect(seriesKey('Oscar Schindler Factory ul Lipowa IMG 7563.jpg')).toBe(seriesKey('Oscar Schindler Factory ul Lipowa IMG 7578.jpg'));
    expect(seriesKey("Schindler's factory - panoramio (1).jpg")).toBe(seriesKey("Schindler's factory - panoramio.jpg"));
    expect(seriesKey('A 2019.jpg')).not.toBe(seriesKey('B 2019.jpg'));
  });

  it('picks the newest, at most two per series and three portrait, ten in all', () => {
    const cands = [
      ...Array.from({ length: 8 }, (_, i) => c(`Lipowa IMG 75${i}0.jpg`, { date: '2024-05-01' })),
      ...Array.from({ length: 6 }, (_, i) => c(`Portrait ${String.fromCharCode(65 + i)} 2023.jpg`, { width: 3000, height: 4000 })),
      ...Array.from({ length: 12 }, (_, i) => c(`Old view ${String.fromCharCode(65 + i)}.jpg`, { date: `20${10 + i}-01-01` })),
    ];
    const g = pickGallery(cands);
    expect(g).toHaveLength(10);
    expect(g.filter((x) => x.file.startsWith('Lipowa'))).toHaveLength(2);
    expect(g.filter((x) => x.height > x.width).length).toBeLessThanOrEqual(3);
    expect(g[0].file.startsWith('Lipowa')).toBe(true); // 2024 first
  });

  it('uses the override list exactly, in its order', () => {
    const cands = [c('A.jpg'), c('B.jpg'), c('Tiny.jpg', { width: 100, height: 80 })];
    expect(pickGallery(cands, ['Tiny.jpg', 'A.jpg', 'Missing.jpg']).map((x) => x.file)).toEqual(['Tiny.jpg', 'A.jpg']);
  });
});
