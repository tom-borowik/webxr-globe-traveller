import { describe, expect, it } from 'vitest';
import info from '../src/data/poi-info.json';
import { DESTINATIONS, cardImage, wiki } from '../src/data';

describe('destination data', () => {
  it('has a Commons photo with a credit for every place', () => {
    for (const d of DESTINATIONS) {
      for (const title of [d.wikipedia, ...(d.pois ?? []).map((p) => p.wikipedia)]) {
        const w = wiki(title);
        expect(w, title).not.toBeNull();
        // local Wikipedia files (e.g. the Eiffel Tower's trademark logo) are not reusable photos
        expect(w!.thumbnail?.src, title).toMatch(/\/wikipedia\/commons\//);
        expect(w!.thumbnail?.credit.artist, title).toBeTruthy();
        expect(w!.thumbnail?.credit.licence, title).toBeTruthy();
      }
    }
    expect(Object.keys(info.pages).length).toBeGreaterThanOrEqual(15);
  });

  it('shows the Eiffel Tower photo whole', () => {
    const img = cardImage(wiki('Eiffel_Tower'));
    expect(img.thumbnail).not.toMatch(/logo/i);
    expect(img.thumbnailFit).toBe('contain');
    expect(img.imageCredit?.label).toContain('Public domain');
  });
});
