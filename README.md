# Globe Traveller

Globe Traveller is a WebXR app that helps tourism students get to know world destinations. It runs in any desktop browser and on Meta Quest, either in the Quest Browser or as an APK packaged with Bubblewrap.

1. **Globe:** spin the Earth (drag, grab or thumbstick) and pick a destination pin to read about it. On Quest the globe stands in your room (passthrough).
2. **City:** a tabletop aerial map or street map with pins for the main points of interest. Pick one to read about it.
3. **Street view:** step into a 360° photo taken at the place. On Quest you look all the way around with your head. Floor markers walk you to nearby photos, and a label points at the landmark.

A 3D compass rose turns with the view on the map and in street view, so north is always clear.

Places without street view can have a **3D photo gallery** instead (first: Schindler's Factory in Kraków): ten Wikimedia Commons photos, each given depth offline by Depth Anything V2 Small, shown as a relief you can see in stereo on Quest or with mouse parallax on desktop.

The proof of concept covers six destinations:
- **Paris:** Eiffel Tower, Arc de Triomphe, Champs-Élysées, Place de la Concorde, Louvre, Notre-Dame and Sacré-Cœur.
- **Nice:** Promenade des Anglais, Hotel Negresco, Place Masséna, Nice Cathedral, Palais Lascaris, Castle Hill and St Nicholas Orthodox Cathedral. Street view is from Panoramax; Castle Hill and the Orthodox cathedral have none yet.
- **Edinburgh:** Edinburgh Castle, Royal Mile, St Giles' Cathedral, Palace of Holyroodhouse, Arthur's Seat, Calton Hill and the National Museum of Scotland. Street view here needs a Mapillary token (see below).
- **Rome:** Colosseum, Roman Forum, Pantheon, Trevi Fountain, Spanish Steps, Piazza Navona and St. Peter's Basilica. Street view is from Mapillary too; the Roman Forum has none yet.
- **Kraków:** Main Market Square, St. Mary's Basilica, Wawel Castle, Kazimierz, the Barbican, Collegium Maius and Schindler's Factory. Street view is from Mapillary; Kazimierz, Collegium Maius and Schindler's Factory have none yet.
- **Prague:** Old Town Square, the Astronomical Clock, Charles Bridge, Prague Castle, the Lennon Wall, the Dancing House and Wenceslas Square. Street view is from Mapillary; Wenceslas Square has none yet.

## Open data
| What | Source | Licence |
|---|---|---|
| 360° street imagery (France) | [Panoramax](https://panoramax.fr) (open, federated, no API key) | CC BY-SA 4.0 / Etalab 2.0 |
| 360° street imagery (elsewhere) | [Mapillary](https://www.mapillary.com) (free client token) | CC BY-SA 4.0 |
| City maps (France) | [IGN Géoplateforme](https://geoservices.ign.fr/) orthophotos and Plan IGN | Etalab 2.0 |
| City maps (elsewhere) | OpenStreetMap via [OpenFreeMap](https://openfreemap.org), rendered at build time | ODbL |
| Place photos | Wikimedia Commons (credited on each card) | Per photo |
| Globe | NASA Blue Marble | Public domain |
| Borders | Natural Earth | Public domain |
| Place descriptions | Wikipedia | CC BY-SA 4.0 |

**Why Panoramax first, Mapillary only where needed:**
- It has true 360° panoramas at every Paris POI (up to 13888 px wide) under open licences.
- It needs no account or token.
- It is a commons project.
- Mapillary has wider coverage worldwide but needs a Meta access token, so it is used only where Panoramax has nothing (Edinburgh, Rome, Kraków, Prague): `src/imagery/mapillary.ts`.

## Narration
Each scene has a short voiceover: a welcome on the globe, an intro per city, and one per place. The scripts are in `src/data/narration.json`. They are rendered offline with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0, voice `bf_isabella`) to 64 kbps mono MP3s in `public/audio/`:
```sh
npm run voice          # renders only the clips whose script changed (first run downloads Kokoro, CPU only)
npm run voice:check    # verifies format and length of every file
```
Listen at http://localhost:5173/tests/audio-review.html while `npm run dev` runs. Students can pause or mute narration from the bottom-right buttons, or from the Pause/Mute keys in XR, and mute is remembered.

## Develop
```sh
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run test:e2e     # browser + emulated Quest 3 tests (needs network)
```
**Street view outside France** uses Mapillary, through the site's own `/mly` proxy (blockers often stop Meta's domains, and the token stays off the page):
1. Create an app at https://www.mapillary.com/dashboard/developers.
2. Copy `.env.example` to `.env.local` and paste the app's client token into `MAPILLARY_TOKEN` (no `VITE_` prefix). `.env.local` is git-ignored.
3. Restart the dev server.
4. For the deployed site, store the same token as a Cloudflare secret: `wrangler pages secret put MAPILLARY_TOKEN --project-name globe-traveller`.

To test on a Quest, run `npm run dev:https`, or connect by USB and run `adb reverse tcp:5173 tcp:5173`. Then open the URL in the Quest Browser.

**Adding a destination:** add it to `src/data/destinations.json` with its `map` and `pois`. Then run:
- `npm run data:poi` for the descriptions
- `npm run data:panos <poi-id>` to choose a `pano` id for each POI

## Deploy and package for Quest
See `CLAUDE.md` → Quest app. In short:
```sh
set -a; . ~/.config/step-explorer/cloudflare.env; . ~/.config/step-explorer/android.env; set +a
npm run deploy && npm run quest:manifest && npm run deploy && npm run quest:build
adb install -r dist-apk/globe-traveller-1.0.0-1.apk
```
