// Open data used by the app, with licences. Shown in the desktop Credits dialog and the XR credits panel.
export const CREDITS: { what: string; source: string; licence: string; url: string }[] = [
  { what: 'Globe imagery', source: 'NASA Blue Marble (via Wikimedia Commons)', licence: 'Public domain', url: 'https://visibleearth.nasa.gov/collection/1484/blue-marble' },
  { what: 'Country borders', source: 'Natural Earth', licence: 'Public domain', url: 'https://www.naturalearthdata.com/' },
  { what: 'City maps (France)', source: 'IGN Géoplateforme, orthophotos and Plan IGN', licence: 'Licence Ouverte Etalab 2.0', url: 'https://geoservices.ign.fr/' },
  { what: 'City maps (elsewhere)', source: 'OpenStreetMap contributors, via OpenFreeMap / OpenMapTiles', licence: 'ODbL', url: 'https://www.openstreetmap.org/copyright' },
  { what: 'Street-level 360° imagery', source: 'Panoramax contributors (photographer shown in street view)', licence: 'CC BY-SA 4.0 / Etalab 2.0', url: 'https://panoramax.fr/' },
  { what: 'Place descriptions', source: 'Wikipedia', licence: 'CC BY-SA 4.0', url: 'https://en.wikipedia.org/' },
  { what: 'Narration voice', source: 'Kokoro-82M by hexgrad (voice bf_isabella), rendered offline', licence: 'Apache 2.0', url: 'https://huggingface.co/hexgrad/Kokoro-82M' },
  { what: 'Icons', source: 'Phosphor Icons', licence: 'MIT', url: 'https://phosphoricons.com/' },
  { what: 'Place photos', source: 'Wikimedia Commons contributors (photographer shown on each card)', licence: 'Per photo: CC BY / CC BY-SA / CC0 / public domain', url: 'https://commons.wikimedia.org/' },
  { what: '3D photo galleries', source: 'Wikimedia Commons contributors (photographer shown with each photo); depth by Depth Anything V2 Small, estimated offline', licence: 'Photos: per photo · model: Apache 2.0', url: 'https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf' },
];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function creditsHtml(): string {
  const rows = CREDITS.map(
    (c) => `<tr><th>${esc(c.what)}</th><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.source)}</a></td><td>${esc(c.licence)}</td></tr>`,
  ).join('');
  return `<h2>Credits</h2><p>Globe Traveller is built entirely on open data.</p><table>${rows}</table>`;
}
