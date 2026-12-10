# Globe Traveller

Globe Traveller is a WebXR app that helps tourism students get to know world destinations. It runs in any desktop browser and on Meta Quest, either in the Quest Browser or as an APK packaged with Bubblewrap.

1. **Globe:** spin the Earth (drag, grab or thumbstick) and pick a destination pin to read about it. On Quest the globe stands in your room (passthrough).
2. **City:** a tabletop aerial map or street map with pins for the main points of interest. Pick one to read about it.
3. **Street view:** step into a 360° photo taken at the place. On Quest you look all the way around with your head. Floor markers walk you to nearby photos, and a label points at the landmark.

The proof of concept covers Paris: Eiffel Tower, Arc de Triomphe, Champs-Élysées, Place de la Concorde, Louvre, Notre-Dame and Sacré-Cœur.

## Open data
| What | Source | Licence |
|---|---|---|
| 360° street imagery | [Panoramax](https://panoramax.fr) (open, federated, no API key) | CC BY-SA 4.0 / Etalab 2.0 |
| City maps (France) | [IGN Géoplateforme](https://geoservices.ign.fr/) orthophotos and Plan IGN | Etalab 2.0 |
| Globe | NASA Blue Marble | Public domain |
| Borders | Natural Earth | Public domain |
| Place descriptions | Wikipedia | CC BY-SA 4.0 |

**Why Panoramax rather than Mapillary:**
- It has true 360° panoramas at every Paris POI (up to 13888 px wide) under open licences.
- It needs no account or token.
- It is a commons project.
- Mapillary has wider coverage worldwide but needs a Meta access token. Its `StreetImageryProvider` can be added next to `src/imagery/panoramax.ts` for places outside France.

## Develop
```sh
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run test:e2e     # browser + emulated Quest 3 tests (needs network)
```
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
