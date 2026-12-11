#!/usr/bin/env node
// Bake Wikipedia summaries (CC BY-SA 4.0) for every destination and POI into src/data/poi-info.json,
// so the app works offline and the text students see doesn't change under them. Re-run to refresh.
//
// Thumbnails always come from Wikimedia Commons, with the photographer and licence recorded for the card:
//  - an explicit `image` (Commons file name) on the destination/POI wins;
//  - a summary thumbnail hosted locally on Wikipedia (not Commons) is usually a non-free logo
//    (the Eiffel Tower's was its trademark logo), so it is replaced by the item's Wikidata image (P18).
import fs from 'node:fs';

const UA = { 'User-Agent': 'globe-traveller-build/0.1 (educational WebXR app)', Accept: 'application/json' };
const THUMB_W = 640;
const data = JSON.parse(fs.readFileSync('src/data/destinations.json', 'utf8'));

const items = new Map(); // wikipedia title → { image? }
for (const d of data.destinations) {
  if (d.wikipedia) items.set(d.wikipedia, { image: d.image });
  for (const p of d.pois ?? []) if (p.wikipedia) items.set(p.wikipedia, { image: p.image });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET JSON, paced and retried: Wikimedia answers bursts with 429 (honour Retry-After). */
async function json(url, tries = 5) {
  for (let i = 0; ; i++) {
    await sleep(300);
    const r = await fetch(url, { headers: UA });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && i < tries) {
      const wait = Number(r.headers.get('retry-after')) * 1000 || 2000 * 2 ** i;
      console.warn(`  ${r.status}, retrying in ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    throw new Error(`${r.status} ${url}`);
  }
}

const strip = (html) => (html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** Commons' "No machine-readable author provided. X~commonswiki assumed (…)" → "X". */
function artistName(raw) {
  const a = strip(raw);
  const assumed = /No machine-readable author provided\.\s*(.+?)\s+assumed/i.exec(a);
  return (assumed ? assumed[1] : a).replace(/~commonswiki\b/g, '');
}

/** Commons file name from a upload/thumb URL on /wikipedia/commons/, or null when the file is local to a wiki. */
function commonsFile(src) {
  const m = /\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/.exec(src ?? '');
  return m ? decodeURIComponent(m[1]) : null;
}

/** Thumbnail URL, size and credit for a Commons file. */
async function commonsImage(file) {
  const j = await json(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=${THUMB_W}&titles=${encodeURIComponent(`File:${file}`)}`,
  );
  const info = Object.values(j.query.pages)[0]?.imageinfo?.[0];
  if (!info) throw new Error(`no such Commons file: ${file}`);
  const m = info.extmetadata ?? {};
  return {
    src: info.thumburl,
    width: info.thumbwidth,
    height: info.thumbheight,
    credit: { artist: artistName(m.Artist?.value) || 'Unknown', licence: strip(m.LicenseShortName?.value) || 'see source', url: info.descriptionurl },
  };
}

async function wikidataImage(qid) {
  const j = await json(`https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=${qid}&property=P18`);
  return j.claims?.P18?.[0]?.mainsnak?.datavalue?.value ?? null;
}

const out = {};
for (const [t, { image }] of items) {
  let j;
  try {
    j = await json(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`);
  } catch (err) {
    console.warn(`skip ${t}: ${err.message}`);
    continue;
  }
  let file = image ?? commonsFile(j.thumbnail?.source);
  let why = image ? 'explicit image' : 'summary';
  if (!file && j.wikibase_item) {
    file = await wikidataImage(j.wikibase_item);
    why = `Wikidata P18 (summary thumbnail is not on Commons)`;
  }
  const thumbnail = file ? await commonsImage(file) : null;
  out[t] = {
    title: j.title,
    description: j.description ?? '',
    extract: j.extract ?? '',
    thumbnail,
    url: j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(t)}`,
  };
  console.log(`${t}: ${out[t].extract.length} chars; image ${file ?? 'none'} (${why}) · ${thumbnail?.credit.artist} · ${thumbnail?.credit.licence}`);
}
fs.writeFileSync('src/data/poi-info.json', JSON.stringify({ source: 'Wikipedia (CC BY-SA 4.0); images Wikimedia Commons', fetched: new Date().toISOString().slice(0, 10), pages: out }, null, 2) + '\n');
console.log(`wrote src/data/poi-info.json (${Object.keys(out).length} pages)`);
