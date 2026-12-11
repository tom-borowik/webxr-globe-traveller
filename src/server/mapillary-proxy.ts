// Same-origin proxy for Mapillary, shared by the Cloudflare Pages Function (functions/mly/[[path]].ts) and
// the Vite dev server (vite.config.ts). Why:
//  - Browsers' tracker protection and content blockers often block Meta domains (graph.mapillary.com,
//    *.fbcdn.net): Firefox reported "CORS request did not succeed" with status (null).
//  - The access token stays on the server (a Cloudflare secret) instead of in the public bundle.
//
// Routes (GET only):
//   /mly/api/images?bbox=…&limit=…&is_pano=…   → graph.mapillary.com/images (search)
//   /mly/api/<image id>                          → graph.mapillary.com/<id>
//   /mly/img?u=<https://…fbcdn.net/…>            → the picture itself
// Picture URLs in API answers are rewritten to /mly/img, so the browser never talks to Meta directly.

const GRAPH = 'https://graph.mapillary.com';
const FIELDS = new Set([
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
]);
const SEARCH_PARAMS = ['bbox', 'limit', 'is_pano'];
const IMAGE_HOST = /(^|\.)fbcdn\.net$/;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Rewrite picture URLs in an API answer to go through /mly/img. */
function proxyImages(img: Record<string, unknown>): Record<string, unknown> {
  for (const k of ['thumb_2048_url', 'thumb_original_url']) {
    const u = img[k];
    if (typeof u === 'string') img[k] = `/mly/img?u=${encodeURIComponent(u)}`;
  }
  return img;
}

export async function handleMapillary(request: Request, token: string | undefined, fetchFn: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json(405, { error: 'GET only' });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^.*?\/mly\//, '');

  if (path === 'img') {
    let target: URL;
    try {
      target = new URL(url.searchParams.get('u') ?? '');
    } catch {
      return json(400, { error: 'bad image url' });
    }
    // only Mapillary's picture CDN: never an open proxy
    if (target.protocol !== 'https:' || !IMAGE_HOST.test(target.hostname)) return json(400, { error: 'not a Mapillary picture' });
    const r = await fetchFn(target.toString());
    if (!r.ok || !r.body) return json(r.status || 502, { error: `picture ${r.status}` });
    const headers = new Headers({ 'Content-Type': r.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    const len = r.headers.get('content-length');
    if (len) headers.set('Content-Length', len); // keeps the app's download progress bar working
    return new Response(r.body, { status: 200, headers });
  }

  if (!token) return json(503, { error: 'Mapillary is not configured on this server (MAPILLARY_TOKEN)' });
  const m = /^api\/(images|\d+)$/.exec(path);
  if (!m) return json(404, { error: 'unknown route' });
  const q = new URLSearchParams({ access_token: token });
  const fields = (url.searchParams.get('fields') ?? '').split(',').filter((f) => FIELDS.has(f));
  q.set('fields', (fields.length ? fields : [...FIELDS]).join(','));
  if (m[1] === 'images') for (const k of SEARCH_PARAMS) if (url.searchParams.has(k)) q.set(k, url.searchParams.get(k)!);
  const r = await fetchFn(`${GRAPH}/${m[1]}?${q}`);
  if (!r.ok) return json(r.status, { error: `Mapillary ${r.status}` });
  const body = (await r.json()) as { data?: Record<string, unknown>[] } & Record<string, unknown>;
  if (Array.isArray(body.data)) body.data = body.data.map(proxyImages);
  else proxyImages(body);
  // searches change slowly; signed picture URLs inside expire after some hours, so keep this short
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
}
