# Globe Traveller

A WebXR app for tourism students. It runs in desktop browsers and on Meta Quest, as a Bubblewrap TWA packaged the same way as Auto Explorer (`../webxr-step-explorer`).

The student path is: spin a 3D globe → pick a destination → see a tabletop map with POI pins → open a POI's 360° street view. In XR the student looks around with head tracking.

The proof of concept covers Paris, Nice, Edinburgh, Rome, Kraków and Prague (7 POIs each). The other destinations on the globe are marked "coming soon".

## Commands
- `npm run dev`: dev server on :5173.
- `npm run dev:https`: serves on the LAN for a headset. Alternatively, `adb reverse tcp:5173 tcp:5173`.
- `npm test`: unit tests (vitest, `tests/*.test.ts`).
- `npm run test:e2e`: Playwright tests. They include XR on an emulated Quest 3 (IWER), and they need network access because they load live open data.
- `npm run typecheck`, `npm run build`.
- Data refresh:
  - `npm run data:poi`: Wikipedia summaries → `src/data/poi-info.json`.
  - `npm run data:panos [poi-id] [radius]`: lists 360° Panoramax candidates for a POI.
  - `npm run data:globe`: globe texture and borders.
  - `npm run voice`: renders changed narration clips (see Narration); `npm run voice:check` verifies the MP3s.
  - `npm run gallery -- <dest>/<poi> [--force]`: bakes a place's 3D photo gallery (see 3D photo galleries).
  - `node scripts/data/bake-map.mjs <destination-id>`: renders an OpenStreetMap city map (OpenFreeMap vector tiles, MapLibre in headless Chromium) to `public/maps/<id>-liberty.jpg` + `.json` (exact bounds).
- `npm run icons`: regenerates the icons and the APK banner from the globe texture.
- `node scripts/dev/live-check.mjs [url]`: smoke-tests the deployed site (globe → map → street view, no errors).
- Deploy and APK: `npm run deploy` → `npm run quest:manifest` → `npm run quest:build`. These are the same steps and secrets as Auto Explorer; see below.

## Architecture
- **One renderer, one XR session.**
  - `AppShell` (`src/app/app.ts`) switches scenes and never navigates: a WebXR session can't survive a page load.
  - The scenes are `globe`, `city:<id>` and `street`.
  - The URL hash routes desktop navigation in `src/pages/main.ts`: `#paris`, `#paris/eiffel-tower`.
  - `?xr=auto` enters XR at launch. It is the APK's start URL.
  - A navigation asked for during a scene switch (Back while a panorama loads) is queued, latest wins, and runs when the switch ends; the in-flight switch then skips its `pushState`. Side effects of a navigation go in `go`'s `before` (e.g. `street.open`), so they wait too.
- **Input:** `BaseScene` (`src/app/base-scene.ts`) turns mouse events, XR select/squeeze, thumbsticks and B/Y into `pick` / `select` / `drag*` / `thumb` / `back`.
  - A scene only says what a ray hits.
  - XR UI is `CanvasPanel` (`src/xr/panel.ts`). Desktop UI is DOM in `scene.dom`.
  - `InfoCard` (`src/ui/info-card.ts`) draws one data model both ways.
  - **Icons:** Phosphor (`@phosphor-icons/core`, regular weight, MIT) through `src/ui/icons.ts`, named by meaning (`'globe'`, `'street'`, `'close'`…). `icon()` gives inline SVG for the DOM. `drawIcon()` fills the same path data on XR canvas panels with `Path2D`, because emoji and symbol glyphs aren't reliable in the Quest browser's canvas fonts. `PanelButton` and `CardAction` take an optional `icon`. Import only the icons used (`?raw`), so the rest stay out of the bundle.
- **XR placement** always uses `XRHost.head`, never `renderer.xr.getCamera()`, because that is the left eye.
  - Scenes re-place themselves on the reference space `reset` event (Quest: hold the Meta button). They do this through `needsPlacement`.
- **Controller models** are Meta's Quest Touch Plus GLBs from `@webxr-input-profiles/assets`, bundled into `public/xr-profiles/`.
  - They need an environment map, or they render black in scenes without lights such as street view. `AppShell` makes one with PMREM from `RoomEnvironment` and hands it to `XRHost.environment`, which sets it on the controller models (`setEnvironmentMap`) and on hand meshes once loaded (`XRHandModelFactory` onLoad).
  - Don't use `scene.environment` for this: it washed out the city's pin colours, and `envMapIntensity: 0` did not stop it (three r187).
  - `XRHost` resolves `xr-profiles` against the app base, not the page. `findProfiles` parses the JSON because SPA fallbacks answer missing files with a 200.
- **Loading feedback:**
  - An inline boot loader in `index.html` stays until the first scene shows.
  - In XR, a "Loading…" tag sits in front of the head while a scene switch prepares (`AppShell.updateLoadingTag`).
  - Panorama downloads stream with byte progress (`pano-texture.ts`), shown in the status line and on the XR panel, which redraws at most ~6×/s.
- **Moving the city map (XR):** grip anywhere, or trigger-drag on an empty part of the map, and the map follows the hand (`CityScene.grab` / `updateGrab`). It follows the hand's position and turn (yaw only), so the map stays level. The card and control panels are children of `root`, so they move with it. A view reset re-places the map and drops the grab.
- **Narration** (`src/audio/narrator.ts`, one shared `shell.narrator`):
  - **Clips:** 49, rendered offline by **Kokoro-82M**, voice `bf_isabella`, as MP3 64 kbps mono 24 kHz, in `public/audio/` + `manifest.json`.
  - **Scripts:** in `src/data/narration.json`. Clip ids are `globe`, `city:<dest>` and `poi:<dest>/<poi>`.
  - **Generator:** `tools/voice/generate.py`, a uv project with CPU-only torch; no ffmpeg or espeak-ng install needed (LAME through `lameenc`; misaki brings espeak).
    - It hashes text + voice + speed + Kokoro version, so only edited clips re-render.
    - It checks every file's MPEG frame headers and fails if they're wrong.
  - **Pronunciation:** use `[word](/phonemes/)` in misaki's alphabet (A = "ay", I = "eye", Q = British "oh", ɹ = r). Check with `npm run voice -- --only <id> --phonemes`.
  - **Listening:** at `tests/audio-review.html` (dev server). Nobody has verified the audio by ear except through that page.
  - **When clips play:**
    - welcome on the first globe visit per browser session (`sessionStorage gt:welcomed`); later globe visits stop narration
    - city intro on arrival, not when coming back from street view (`shell.previous`)
    - place clip when its card opens; closing the card stops it
    - street view `ensure()`s the place's clip, so it continues
  - **Mute** silences without stopping and persists in `localStorage gt:muted`; **pause** is per clip.
  - **Fades:** a clip fades out (150 ms) before it is stopped, paused or replaced, and fades in (80 ms) when it starts or resumes, by ramping the element's `volume`. Steps use `setTimeout`, because `window.requestAnimationFrame` stops during an XR session. Mute stays instant.
  - **Autoplay:** browsers refuse audio before a user gesture. A refused clip waits (`pending`) and `unlock()` starts it on the first click, key, or XR select/squeeze. Playwright runs with `--autoplay-policy=no-user-gesture-required`; the refused path is unit-tested.
  - **Controls:** desktop `.audio-controls` (bottom right, `hud.ts`); XR Pause/Mute keys on each scene's panel (`src/ui/audio-buttons.ts`).
- **Snap turn:** stick right turns the user right, so `content.rotation.y` increases. The XR test checks it with the landmark label.
- **Compass rose** (`src/xr/compass.ts`, `CompassRose`): a faceted 8-point star with N/E/S/W that eases (shortest arc) onto north.
  - Desktop: in the bottom-left screen corner, a child of the camera (`placeHud`; the scenes add their camera to the scene so it renders), facing the eye and sized in pixels. Hidden in XR, where the camera's children don't follow the head.
  - City, XR: on the corner of the map base (a child of `root`), so it turns with grab; map north is the root's -Z.
  - Street, XR: beside the panel (`placePanel`). North is `StreetScene.northHeading`: `worldHeadingOf(0, …)` minus the snap turn.
  - `setNorth(northDeg, frameYaw)` takes the yaw of the frame the rose sits in (`viewYaw(camera.quaternion)` for the corner one). Overlay roses (corner, panel) skip the depth test, so their parts draw in `renderOrder`.
- **AR first:** passthrough comes first, so the globe and map stand in the room. `BaseScene` sets `scene.background = null` in AR.
  - The street-view sphere is opaque, so it covers passthrough.

### Street view orientation
The orientation maths is in `src/scenes/street/orientation.ts` and is unit-tested.
- **Conventions:**
  - World heading 0 = -Z.
  - The pano sphere is an inverted `SphereGeometry`.
  - Compass bearing `c` shows at world heading `270 - R + (c - A)`, where `R` is the sphere rotation and `A` is the picture's `view:azimuth`, the compass direction of the image centre.
- **Entering** a street view faces the POI: `rotationFacing`.
  - The POI's `facing` overrides that on its curated picture (any distance: the curator chose the view, e.g. with the debug panel), and on any picture standing on the POI (closer than 25 m; avenues such as the Champs-Élysées). The floating name label always points at the place itself.
- **Hopping** to a neighbour keeps north fixed: `rotationKeepingNorth`.
- **Don't apply `pers:pitch`/`pers:roll`.** GoPro Max pictures are already levelled in-camera, so the values would tilt them.
  - If a picture's horizon is tilted, curate a different picture instead.

## Open data
- **Street imagery** sits behind the `StreetImageryProvider` interface (`src/imagery/`), chosen per destination by `imagery` in `destinations.json` (`providerFor` in `main.ts`).
  - **Panoramax** (default, France): no API key.
  - **Mapillary** (Edinburgh; anywhere outside France) is reached **only through the site's own `/mly` proxy** (`src/server/mapillary-proxy.ts`; Cloudflare Pages Function `functions/mly/[[path]].ts`, Vite middleware in dev).
    - Why: tracker protection and content blockers block Meta domains. Firefox reported "CORS request did not succeed", status (null), on `graph.mapillary.com`. Through the proxy the browser only talks to our own origin, and the token stays server-side. The proxy rewrites picture URLs to `/mly/img?u=…` and only fetches `https://*.fbcdn.net` (never an open proxy).
    - The token is `MAPILLARY_TOKEN`: in `.env.local` for dev and builds, and a **Cloudflare Pages secret** in production (`wrangler pages secret put MAPILLARY_TOKEN --project-name globe-traveller`). It must **never** have the `VITE_` prefix: Vite hands every `VITE_` variable to the page in dev, read or not. `vite.config.ts` refuses to start if it does.
    - The build only records whether a token exists (`VITE_MAPILLARY_ENABLED`). The browser test "street view survives tracker blockers" blocks Meta hosts and checks the bundle for `MLY|`.
    - Without the secret in production the proxy answers 503, and Edinburgh's street views fail with a toast. Set the secret before deploying a build that has a token.
    - Cost: Pages Functions run on the Workers free plan (100,000 function requests/day; static files don't count). An Edinburgh street view makes about 4–6 `/mly` requests. Past the limit the function fails for the day; nothing is billed on the free plan.
    - Check a deploy with `node scripts/dev/blocked-meta-check.mjs`: it loads Edinburgh street views in Chromium and Firefox with Meta's domains blocked.
  - Panoramax had **0** 360° pictures at all 10 Edinburgh landmarks checked, and Wikimedia Commons had a usable full sphere only at Calton Hill, hence Mapillary.
  - **Wikimedia Commons** (`src/imagery/commons.ts`): single curated full spheres (Pano360 template) for places no service covers. A POI picks it with `imagery: "commons"` and `pano: "<file name>"`.
    - Commons has no heading, so set `panoHeading`, the compass direction of the image centre, found from landmarks in the picture.
    - Never download the original (Calton Hill's is 12750 px, 65 MB): it uses Wikimedia's standard 3840 px thumbnail as full resolution and 1920 px as the preview.
    - There is no "nearby" search, so no floor markers to hop.
  - **Mapillary headings:** the image centre is `computed_compass_angle`, verified on the castle and museum pictures. Some uploads (AllWays360) report exactly 0 for both angles, meaning no orientation (`headingKnown: false`): curate `panoHeading` for them (Arthur's Seat: 10°), and a hop to such a picture keeps the previous picture's heading.
  - **Edinburgh coverage, checked 2026-12-11:**
    - Mapillary has full spheres near the castle (Grassmarket, the castle visible above), the museum and the Arthur's Seat summit, but none on the Royal Mile, at Holyroodhouse or on Calton Hill.
    - Commons fills Calton Hill (summit sphere) and Holyroodhouse (a sphere from Salisbury Crags overlooking it; the palace itself sits below the slope).
    - The Royal Mile and St Giles' have no open 360° imagery: `streetView: false`, and the card says "No 360° imagery here yet".
  - **Rome coverage, checked 2026-12-11:**
    - Panoramax had 1–2 pictures near the 7 sights, so Rome uses Mapillary, which has dense recent full spheres at all of them except the Roman Forum.
    - Neither service has pictures inside the Forum, on the Capitoline overlooks or on the Palatine. The nearby ones on Via dei Fori Imperiali show the Imperial Fora instead, and the only Commons "360" picture there (Arch of Septimius Severus) is a cylindrical strip. So the Forum has `streetView: false`.
    - The Trevi Fountain's Wikipedia coordinate is about 15 m south of the fountain; the POI uses OpenStreetMap's. Trevi and Piazza Navona have pictures within 25 m, so they set `facing`. The Pantheon picture has no heading (`panoHeading: 191`).
  - **Kraków coverage, checked 2026-12-11:**
    - Panoramax has nothing at any of the 7 places, and Commons has no full spheres, so Kraków uses Mapillary.
    - Usable: Main Market Square, St. Mary's (both 2017, the photographer's hand at the bottom), Wawel Hill (it faces the cathedral, with the castle just behind) and the Barbican.
    - None: Collegium Maius (only Planty park pictures, which can't see the courtyard building), Kazimierz (only car pictures on Dietla/Starowiślna, 200 m off) and Schindler's Factory (nothing within 300 m). They have `streetView: false`.
    - The Barbican picture's GPS sits 5 m from the Barbican, yet the picture shows it about 60 m ahead. So it uses `facing: 35`, read off the picture.
  - **Prague coverage, checked 2026-12-11:**
    - Panoramax has nothing in central Prague, so Prague uses Mapillary, which is dense in the Old Town, the castle and the Lesser Town.
    - Many pictures are by Bahai_Praha (2023): sharp, but with a "Bahá'í Praha" logo patch over the nadir (visible only looking straight down). The Old Town Square, Astronomical Clock and castle courtyard pictures are theirs; Charles Bridge, Lennon Wall and the Dancing House are jeffreymartin's (black nadir).
    - None: Wenceslas Square (no full sphere within 170 m of the square). It has `streetView: false`.
    - The Dancing House and Charles Bridge pictures were picked in the debug panel (`facing: 176` and `309`, 34 m and 44 m from their pins). Old Town Square (facing the Týn Church), the clock, the castle courtyard (facing St Vitus) and the Lennon Wall have pictures within 25 m, so they set `facing`.
    - `npm run data:poi` skips a page whose fetch fails and drops it from `poi-info.json`: check `git diff` for removed pages after a run (Paris was dropped once by a timeout).
  - **Nice coverage, checked 2026-12-11:**
    - Nice uses Panoramax (France) and IGN maps like Paris. July 2024 IGN car pictures cover the Promenade, the Negresco and Place Masséna (the car roof shows at the bottom, and Masséna has Tour de France fencing). June 2024 pedestrian pictures (the photographer's cap at the bottom) cover the old town.
    - None: Castle Hill (Panoramax, Mapillary and Commons have no sphere on the hill; the nearest are lanes at its foot) and the Orthodox cathedral (only car pictures 120 m off, which can't see it). They have `streetView: false`. Castle Hill's card photo is the view from the top (`image`).
    - Nice's Panoramax pictures are on hosts Node's `fetch` times out on from here; download previews with curl.
    - Place Masséna's pin sits on the square's east side, so its view turns to the arcades rather than the event fencing. Nice Cathedral and Palais Lascaris have pictures within 25 m, so they set `facing`; so does the Promenade, whose pin is on its picture.
    - Narration says Nice as `[Nice](/nˈiːs/)`: plain "Nice" is read like the adjective.
  - **Curating:** run `npm run data:panos <poi> [radius]`, then download candidates' previews and *look at them*. The nearest picture is often a side street that can't see the landmark.
  - The Panoramax rules below are about Panoramax only.
  - A picture counts as 360° only when it declares it (`field_of_view: 360` or GPano equirectangular) **and** it is about 2:1. The ratio check drops cylindrical strips.
  - Curated picture ids are in `src/data/destinations.json` (`pano`). The app falls back to a live search around `viewpoint`.
  - Search results by bbox are *not* sorted by distance and are capped by `limit`. In dense areas, search small areas.
  - `src/imagery/panoramax.ts` must only use type imports and no TS parameter properties, because Node's type stripping runs it in `curate-panos.mjs`.
  - Some IGN-instance pictures (`panoramax.ign.fr/api/pictures/...`) returned errors. Prefer pictures on the osm-fr and OVH hosts.
- **HD loading:** sizes range from 3 to 18 MB, and some pictures are up to 13888 px wide.
  - They are decoded with `createImageBitmap` straight to ≤ 6144 px using the metadata size (`pano-texture.ts`). Never decode full-size first: it can take ~385 MB on the headset.
  - Textures have no mipmaps.
- **Maps** (`src/geo/tiles.ts`, `MAP_PROVIDERS`; a destination lists its `map.styles`, first shown first, one style hides the switch):
  - **France:** IGN Géoplateforme WMTS tiles (aerial and Plan IGN), Etalab 2.0, no key, stitched at runtime into one canvas texture at the zoom that fits 4096 px.
  - **Elsewhere:** `osm-liberty`, a map *baked at build time* by `scripts/data/bake-map.mjs` and shipped in `public/maps/`. Re-bake after changing a destination's `bbox`.
  - **No live OSM raster tiles:** tile.openstreetmap.org's policy forbids distributed apps (an APK), and CARTO basemaps now serve an "API KEY REQUIRED" placeholder image with a 200 (curl checks pass; look at the pixels).
  - Both kinds give a `MapProjection` (lat/lon → image fractions); pins are placed with it.
  - Name tags on the map and globe are decluttered in view space every frame (`src/xr/declutter.ts`): nearest first, overlapping tags are lifted. This works from any side, which matters once the map is moved.
- **Globe:** NASA Blue Marble from Wikimedia Commons, because `eoimages.gsfc.nasa.gov` was unreachable from here. Borders are Natural Earth 110m.
- **Text:** Wikipedia summaries, baked at build time.
- **Card photos:** always Wikimedia Commons, with photographer and licence shown on the card. A summary thumbnail that is local to Wikipedia (the Eiffel Tower's was its trademark logo) is replaced by the item's Wikidata image (P18); a POI can name its own Commons file with `image`. The script paces requests and retries 429s.
- Every source is credited in `src/ui/credits.ts`, and the photographer and licence show in street view. Keep both.
- **Network:** CORS is open on api.panoramax.xyz, both image hosts, data.geopf.fr and Wikimedia. Node's `fetch` sometimes times out on `panoramax.openstreetmap.fr` from this machine where curl works.

## 3D photo galleries
For places without street view (proof of concept: Kraków's Schindler's Factory). The card offers "3D photo gallery" instead of "No 360° imagery here yet" when the POI has `gallery` (`#krakow/schindler-factory/gallery`).
- **Bake** (`npm run gallery -- krakow/schindler-factory`):
  - `scripts/data/fetch-gallery.mjs` reads the Commons category (POI `gallery.category`, else Wikidata P373, plus direct subcategories) and picks 10 with `src/data/gallery-pick.ts` (unit-tested): open-licence JPEGs, long side ≥ 1600 px, no plaques/maps/film stills/edits, at most 2 per numbered series and 3 portrait, newest first. Nazi-insignia close-ups (museum exhibits) are never picked automatically, only by hand. `gallery.files` (Commons names, in order) overrides the pick.
  - It downloads Wikimedia's standard 1920/1280 px thumbnails through curl, never originals, into `public/gallery/<dest>-<poi>/NN.jpg` + `manifest.json` (title, author, licence, Commons page).
  - `tools/depth/depth.py` (uv project, CPU torch, like `tools/voice`) scales photos to ≤ 1600 px and writes `NN-depth.png` with **Depth Anything V2 Small** (Apache-2.0; the Base/Large checkpoints are CC BY-NC, don't use them): 8-bit, ≤ 512 px, near = white, blurred a little. Unchanged photos are skipped (hash in the manifest).
- **Viewer** (`src/scenes/gallery/gallery-scene.ts`, scene `gallery`): one photo at a time on a 256×256 plane. The material's vertex shader (`onBeforeCompile`) pushes each vertex back by `(1 - depth) × 7.5 %` of the width, so it is a real relief: stereoscopic in XR, parallax on desktop (the camera drifts with the mouse).
  - Desktop: Prev/Next, thumbnails, ←/→. XR: ~1.9 m wide, 2 m ahead, panel below (Prev, Next, Map, audio), thumbstick left/right, B/Y back.
  - Each photo's author and licence show in the bar and on the panel; textures are cached per gallery and disposed when another one opens.
- **Curating** (`?debug`, `src/scenes/gallery/gallery-debug.ts`): lists the photos in use (drop, move up) and every other photo in the category, fetched live from Commons (`origin=*`); others preview flat (no depth until baked). "Copy list" gives `{"poi":"dest/poi","gallery":[…]}`: put it in `gallery.files` and run `npm run gallery` again. Debug thumbnails must use a standard Wikimedia width (330 px); other widths are refused.

## Service worker (`public/sw.js`)
- **Install:** it precaches the core files *and* the hashed `/assets/` bundles it reads from `index.html`. Without that, the first visit's bundles never get cached, because they load before the worker controls the page.
- **Matching** uses `ignoreVary: true`. Module scripts send `Origin`, and `Vary: Origin` responses would otherwise never match the precached copies.
- **Cross-origin open data** (tiles, panoramas, thumbnails, Panoramax searches) goes into a separate media cache capped at 400 entries.
- Bump `CACHE` / `MEDIA` when changing caching logic.

## Quest app (APK)
- **Hosting:** Cloudflare Pages project `globe-traveller` (`globe-traveller.pages.dev`), with **no login**: an immersive TWA can't show one.
- **Package:** `dev.pages.globe_traveller`, start URL `/?xr=auto`.
- **Signing:** it uses the **same keystore as Auto Explorer**: `~/.config/step-explorer/auto-explorer.keystore` with `android.env`. Never commit it, never print the passwords, and don't regenerate it.
- **Secrets:** `~/.config/step-explorer/cloudflare.env` for wrangler. Load it with `set -a; . file; set +a` and never echo values.
- **Never run `bubblewrap init`** (interactive). `quest:manifest` runs `scripts/quest/create-twa-manifest.mjs`, then `bubblewrap update` inside `quest-app/`. That needs the live web manifest, so **deploy first**. It also writes `public/.well-known/assetlinks.json`, so **deploy again** after it.
- **`quest:build`** re-applies `patch-gradle.mjs` (SDK 34, mavenCentral) and `patch-icon.mjs`.
- Bump `APP_VERSION` in `create-twa-manifest.mjs` for every APK.
- **Toolchain:** `~/.bubblewrap/` (JDK 17, Android SDK, `config.json`).
- **Wrangler ≥ 4.17x autoconfig** can rewrite `vite.config.ts` and `package.json` and add `wrangler.jsonc`. Check after every wrangler command. The Pages project already exists (created 2026-12-10 with `--force`, which made it a classic Pages project). Plain `wrangler pages deploy` works now; never pass `--force` again.
- **If the APK opens and immediately closes,** domain verification failed. Check `adb logcat | grep -i verification` and that the live `assetlinks.json` matches the fingerprint.

## Testing XR without a headset
- `tests/xr/app-test.html` installs IWER (`metaQuest3`) before the app boots and exposes `window.xrt`. Its helpers are `aimAtPin`, `aimAtButton`, `press`, `centrePixel` and `sideways`.
- IWER's controller pose is the target-ray pose.
- The right controller's B button is `'b-button'`, which is `gamepad.buttons[5]`.
- In AR the canvas is transparent, so screenshots show the page background (navy) where a headset shows the room.
- `window.gt` exposes `{ shell, globe, street, imagery }` for tests and debugging.
- **Debug mode** (`src/app/debug.ts`): `?debug` (or `#debug`) turns it on and it persists (`localStorage gt:debug`); `?debug=0` turns it off. In street view on desktop it adds a panel (`src/scenes/street/street-debug.ts`) listing the other 360° pictures within 150 m of the place's viewpoint. Click one to look at it here, facing the place (`StreetScene.showAlternative`). The copy button gives `{"poi":"dest/poi","pano":"…","facing":N}`: N is the compass bearing at the centre of the view (`StreetScene.viewCompass`). Set `pano`, `facing` and the picture's position as `viewpoint`; drop any `panoHeading` (the copied facing is measured with the picture's own heading).
