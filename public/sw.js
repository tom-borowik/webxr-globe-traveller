// Service worker: makes Globe Traveller work offline after the first visit (used by the Quest app).
// Runtime caching, no build-time precache list:
//  - pages, JSON, manifest: network first, cached copy when offline
//  - hashed bundles (/assets/): cache first (immutable)
//  - textures, data, controller profiles, icons: serve cached, refresh in background
//  - open data from other hosts (map tiles, Panoramax pictures and searches, Wikipedia thumbnails): a separate
//    media cache, capped in entries so 360° pictures can't fill the headset's storage
const CACHE = 'globe-traveller-v7';
const MEDIA = 'globe-traveller-media-v1';
const MEDIA_MAX = 400;
// Module scripts and crossorigin styles send an Origin header; servers answering with Vary: Origin would
// otherwise never match the copies cached at install (fetched without one).
const MATCH = { ignoreVary: true };
const START = './?xr=auto';
const CORE = [START, './', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './textures/earth.jpg', './data/borders.json'];
const MEDIA_HOSTS = ['data.geopf.fr', 'panoramax.openstreetmap.fr', 'panoramax-storage-public-fast.s3.gra.perf.cloud.ovh.net', 'upload.wikimedia.org', 'thumb.wikimedia.org'];
const MEDIA_SUFFIXES = [];
const API_HOSTS = ['api.panoramax.xyz', 'commons.wikimedia.org'];

// Cloudflare Pages serves "pretty" URLs (/index.html → /). Pages are cached under the .html-less key.
const pageKey = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname.replace(/\.html$/, '').replace(/\/index$/, '/') + u.search;
};
const isPage = (req, url) => req.mode === 'navigate' || url.pathname.endsWith('.html');

const cacheable = (res) => res && res.ok && (res.type === 'basic' || res.type === 'cors');

// Responses that went through a redirect can't be replayed for navigations; store a clean copy.
async function store(cache, key, res) {
  if (!cacheable(res)) return;
  const copy = res.redirected ? new Response(await res.clone().blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res.clone();
  await cache.put(key, copy);
}

// The first visit loads the bundles before this worker controls the page, so they would never be cached:
// read them from the page (hashed /assets/ URLs) and cache them with the core files at install.
async function precache() {
  const c = await caches.open(CACHE);
  const urls = new Set(CORE);
  try {
    const html = await (await fetch('./', { cache: 'no-cache' })).text();
    for (const m of html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)) urls.add(`./${m[1]}`);
  } catch {
    /* offline install: nothing more to add */
  }
  await Promise.all(
    [...urls].map((u) => {
      const abs = new URL(u, self.location).href;
      const key = u === START || u === './' ? pageKey(abs) : abs;
      return fetch(u).then((r) => store(c, key, r)).catch(() => {});
    }),
  );
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== MEDIA).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function pageNetworkFirst(req) {
  const cache = await caches.open(CACHE);
  const key = pageKey(req.url);
  try {
    const res = await fetch(req.url, { credentials: 'same-origin', redirect: 'follow' });
    await store(cache, key, res);
    return res.redirected ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
  } catch {
    return (await cache.match(key, MATCH)) || (await cache.match(key, { ...MATCH, ignoreSearch: true })) || Response.error();
  }
}

async function networkFirst(req, name = CACHE) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    await store(cache, req, res);
    if (name === MEDIA) trim(cache);
    return res;
  } catch {
    return (await cache.match(req, MATCH)) || Response.error();
  }
}

async function cacheFirst(req, name = CACHE) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, MATCH);
  if (hit) return hit;
  const res = await fetch(req);
  await store(cache, req, res);
  if (name === MEDIA) trim(cache);
  return res;
}

async function staleWhileRevalidate(req, e) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, MATCH);
  const update = fetch(req)
    .then(async (res) => {
      await store(cache, req, res);
      return res;
    })
    .catch(() => hit ?? Response.error()); // never resolve to undefined (respondWith would throw)
  if (hit) {
    e.waitUntil(update);
    return hit;
  }
  return update;
}

/** Drop the oldest media entries past the cap (keys() is in insertion order). */
let trimming = false;
async function trim(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - MEDIA_MAX; i++) await cache.delete(keys[i]);
  } finally {
    trimming = false;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    if (MEDIA_HOSTS.includes(url.hostname) || MEDIA_SUFFIXES.some((s) => url.hostname.endsWith(s))) e.respondWith(cacheFirst(req, MEDIA));
    else if (API_HOSTS.includes(url.hostname)) e.respondWith(networkFirst(req, MEDIA));
    return;
  }
  const p = url.pathname;
  // Mapillary through the site's own proxy (functions/mly): pictures keep, searches refresh
  if (p.startsWith('/mly/img')) e.respondWith(cacheFirst(req, MEDIA));
  else if (p.startsWith('/mly/api/')) e.respondWith(networkFirst(req, MEDIA));
  else if (p.includes('/assets/')) e.respondWith(cacheFirst(req));
  else if (/\/(textures|data|maps|audio|gallery|xr-profiles|icons)\//.test(p)) e.respondWith(staleWhileRevalidate(req, e));
  else if (isPage(req, url)) e.respondWith(pageNetworkFirst(req));
  else e.respondWith(networkFirst(req));
});
