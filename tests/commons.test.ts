import { describe, expect, it } from 'vitest';
import { CommonsProvider, commonsDate, toPanoMeta } from '../src/imagery/commons';

// Shape of a Commons imageinfo|coordinates page (values from "Calton Hill north panosphere 20211020.jpg").
const page = {
  title: 'File:Calton Hill north panosphere 20211020.jpg',
  coordinates: [{ lat: 55.955739, lon: -3.182414 }],
  imageinfo: [
    {
      width: 12750,
      height: 6375,
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Calton.jpg',
      thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Calton.jpg/3840px-Calton.jpg?utm_source=x',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Calton.jpg',
      extmetadata: {
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Kraftek">Daniel Kraft</a>' },
        LicenseShortName: { value: 'CC BY-SA 3.0' },
        DateTimeOriginal: { value: 'Taken on 20 October 2021, 10:03:06' },
      },
    },
  ],
};

describe('Wikimedia Commons panoramas', () => {
  it('reads dates written in several ways', () => {
    expect(commonsDate('Taken on 20 October 2021, 10:03:06')).toBe('2021-10-20');
    expect(commonsDate('2021-10-19 15:12:00')).toBe('2021-10-19');
    expect(commonsDate('2021:10:19 15:12:00')).toBe('2021-10-19');
    expect(commonsDate('unknown')).toBe('');
  });

  it('uses thumbnails, never the huge original', () => {
    const m = toPanoMeta('Calton.jpg', page)!;
    expect(m.urls.full).toContain('/3840px-');
    expect(m.urls.preview).toContain('/1920px-');
    expect(m.urls.full).not.toBe(page.imageinfo[0].url);
    expect([m.width, m.height]).toEqual([3840, 1920]);
    expect(m.is360).toBe(true);
    expect(m.headingKnown).toBe(false);
    expect(m.author).toBe('Daniel Kraft');
    expect(m.licence).toBe('CC BY-SA 3.0');
    expect(m.capturedAt).toBe('2021-10-20');
    expect([m.lat, m.lon]).toEqual([55.955739, -3.182414]);
  });

  it('asks Commons for one file, CORS-anonymous', async () => {
    let url = '';
    const fake = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ query: { pages: { '1': page } } }));
    }) as unknown as typeof fetch;
    const m = await new CommonsProvider(fake).get('Calton.jpg');
    const q = new URL(url).searchParams;
    expect(q.get('titles')).toBe('File:Calton.jpg');
    expect(q.get('origin')).toBe('*');
    expect(m?.id).toBe('Calton.jpg');
    expect(await new CommonsProvider(fake).findNear()).toEqual([]);
  });
});
