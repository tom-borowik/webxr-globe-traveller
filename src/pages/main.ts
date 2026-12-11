// Globe Traveller: globe → destination map → 360° street view, sharing one renderer and one XR session.
// /?xr=auto is the Quest app's start URL (enters XR at launch).
import '../app/app.css';
import { AppShell, type GoOptions } from '../app/app';
import { DESTINATIONS, destination, type Destination, type ImagerySource, type POI } from '../data';
import { PanoramaxProvider } from '../imagery/panoramax';
import { MapillaryProvider } from '../imagery/mapillary';
import { CommonsProvider } from '../imagery/commons';
import type { StreetImageryProvider } from '../imagery/provider';
import { GlobeScene } from '../scenes/globe/globe-scene';
import { CityScene } from '../scenes/city/city-scene';
import { StreetScene } from '../scenes/street/street-scene';

const root = document.getElementById('app')!;
const boot = document.getElementById('boot');
const bootStatus = document.getElementById('boot-status');
const bootSay = (s: string) => bootStatus && (bootStatus.textContent = s);
bootSay('Loading the globe…');
const shell = new AppShell(root);
const imagery: Record<ImagerySource, StreetImageryProvider> = {
  panoramax: new PanoramaxProvider(),
  // through the site's /mly proxy (the token is server-side); enabled when the build found a token (vite.config.ts)
  mapillary: new MapillaryProvider({
    api: new URL('mly/api', new URL(import.meta.env.BASE_URL, document.baseURI)).href,
    enabled: import.meta.env.VITE_MAPILLARY_ENABLED === 'true',
  }),
  commons: new CommonsProvider(),
};
/** A place's own source wins (a curated Commons sphere), then its destination's, then Panoramax. */
const providerFor = (d: Destination, poi?: POI) => imagery[poi?.imagery ?? d.imagery ?? 'panoramax'];

const globe = new GlobeScene(shell);
shell.add('globe', () => globe);
const street = new StreetScene(shell, providerFor);
shell.add('street', () => street);
for (const d of DESTINATIONS) {
  if (d.status !== 'available') continue;
  shell.add(`city:${d.id}`, () => {
    const city = new CityScene(shell, d, (poi) => poi.streetView !== false && providerFor(d, poi).available);
    city.onStreet = (poi) => void openStreet(d, poi);
    city.onGlobe = () => void go('globe', '');
    return city;
  });
}

async function go(id: string, hash: string, opts: Omit<GoOptions, 'hash'> = {}) {
  try {
    await shell.go(id, { hash, ...opts });
  } catch (err) {
    console.error('[app]', err);
    shell.hud.toast(err instanceof Error ? err.message : String(err));
  }
}

function openCity(d: Destination, push = true) {
  return go(`city:${d.id}`, `#${d.id}`, { push });
}

function openStreet(d: Destination, poi: POI, push = true) {
  // chosen when the switch starts, not now: a street view may still be loading
  return go('street', `#${d.id}/${poi.id}`, { push, force: true, before: () => street.open(d, poi) });
}

globe.onVisit = (d) => void openCity(d);
street.onBack = () => {
  if (street.dest) void openCity(street.dest);
};

/** #paris → city; #paris/eiffel-tower → street view; anything else → globe. */
function route(hash: string, push = false) {
  const [destId, poiId] = decodeURIComponent(hash.replace(/^#/, '')).split('/');
  const d = destId ? destination(destId) : undefined;
  if (d?.status === 'available') {
    const poi = poiId ? d.pois?.find((p) => p.id === poiId) : undefined;
    if (poi) return openStreet(d, poi, push);
    return openCity(d, push);
  }
  return go('globe', '', { push });
}
shell.router = (hash) => void route(hash, hash === '');

(window as unknown as { gt: unknown }).gt = { shell, globe, street, imagery };
void route(location.hash).then(() => {
  // the first scene is showing: fade the boot loader out
  boot?.classList.add('done');
  window.setTimeout(() => boot?.remove(), 500);
  if (new URLSearchParams(location.search).get('xr') === 'auto') shell.autoEnterXR();
});
// Deep links load more before showing (map tiles, a panorama): say so after a moment.
window.setTimeout(() => {
  if (boot && !boot.classList.contains('done') && location.hash) bootSay('Loading the place…');
}, 1500);

// Offline support (production builds only, so it never interferes with the dev server).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('[sw] registration failed', err));
}
