import { describe, expect, it } from 'vitest';
import { handleMapillary } from '../src/server/mapillary-proxy';

const req = (path: string) => new Request(`https://site.test${path}`);

describe('Mapillary proxy', () => {
  it('adds the server token, keeps only known fields and search params, and rewrites picture URLs', async () => {
    let upstream = '';
    const fake = (async (u: string) => {
      upstream = u;
      return new Response(JSON.stringify({ data: [{ id: '1', thumb_2048_url: 'https://scontent-lhr8-1.xx.fbcdn.net/a.jpg?x=1&y=2' }] }));
    }) as unknown as typeof fetch;
    const r = await handleMapillary(req('/mly/api/images?bbox=1,2,3,4&is_pano=true&limit=5&fields=id,thumb_2048_url,secret_field&access_token=client&evil=1'), 'MLY|server', fake);
    const q = new URL(upstream).searchParams;
    expect(upstream).toMatch(/^https:\/\/graph\.mapillary\.com\/images\?/);
    expect(q.get('access_token')).toBe('MLY|server');
    expect(q.get('fields')).toBe('id,thumb_2048_url');
    expect(q.get('bbox')).toBe('1,2,3,4');
    expect(q.has('evil')).toBe(false);
    const body = await r.json();
    expect(body.data[0].thumb_2048_url).toBe('/mly/img?u=' + encodeURIComponent('https://scontent-lhr8-1.xx.fbcdn.net/a.jpg?x=1&y=2'));
    expect(JSON.stringify(body)).not.toContain('MLY|server');
  });

  it('serves pictures only from Mapillary\'s CDN (never an open proxy)', async () => {
    const fake = (async () => new Response('jpeg', { headers: { 'content-type': 'image/jpeg', 'content-length': '4' } })) as unknown as typeof fetch;
    const ok = await handleMapillary(req('/mly/img?u=' + encodeURIComponent('https://scontent.xx.fbcdn.net/p.jpg')), 'T', fake);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-length')).toBe('4');
    for (const bad of ['https://example.com/p.jpg', 'http://scontent.xx.fbcdn.net/p.jpg', 'https://fbcdn.net.evil.com/p.jpg', 'not a url']) {
      const r = await handleMapillary(req('/mly/img?u=' + encodeURIComponent(bad)), 'T', fake);
      expect(r.status, bad).toBe(400);
    }
  });

  it('refuses unknown routes and says when no token is configured', async () => {
    const never = (async () => {
      throw new Error('should not fetch');
    }) as unknown as typeof fetch;
    expect((await handleMapillary(req('/mly/api/me'), 'T', never)).status).toBe(404);
    expect((await handleMapillary(req('/mly/api/images'), undefined, never)).status).toBe(503);
    expect((await handleMapillary(new Request('https://site.test/mly/api/1', { method: 'POST' }), 'T', never)).status).toBe(405);
  });
});
