# Globe Traveller

A WebXR app for tourism students. It runs in desktop browsers and on Meta Quest, as a Bubblewrap TWA packaged the same way as Auto Explorer (`../webxr-step-explorer`).

The student path is: spin a 3D globe → pick a destination → see a tabletop map with POI pins → open a POI's 360° street view. In XR the student looks around with head tracking.

The proof of concept covers Paris (7 POIs). The other destinations on the globe are marked "coming soon".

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
- `npm run icons`: regenerates the icons and the APK banner from the globe texture.
- `node scripts/dev/live-check.mjs [url]`: smoke-tests the deployed site (globe → map → street view, no errors).
- Deploy and APK: `npm run deploy` → `npm run quest:manifest` → `npm run quest:build`. These are the same steps and secrets as Auto Explorer; see below.

## Architecture
- **One renderer, one XR session.**
  - `AppShell` (`src/app/app.ts`) switches scenes and never navigates: a WebXR session can't survive a page load.
  - The scenes are `globe`, `city:<id>` and `street`.
  - The URL hash routes desktop navigation in `src/pages/main.ts`: `#paris`, `#paris/eiffel-tower`.
  - `?xr=auto` enters XR at launch. It is the APK's start URL.
- **Input:** `BaseScene` (`src/app/base-scene.ts`) turns mouse events, XR select/squeeze, thumbsticks and B/Y into `pick` / `select` / `drag*` / `thumb` / `back`.
  - A scene only says what a ray hits.
  - XR UI is `CanvasPanel` (`src/xr/panel.ts`). Desktop UI is DOM in `scene.dom`.
  - `InfoCard` (`src/ui/info-card.ts`) draws one data model both ways.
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
- **Snap turn:** stick right turns the user right, so `content.rotation.y` increases. The XR test checks it with the landmark label.
- **AR first:** passthrough comes first, so the globe and map stand in the room. `BaseScene` sets `scene.background = null` in AR.
  - The street-view sphere is opaque, so it covers passthrough.

### Street view orientation
The orientation maths is in `src/scenes/street/orientation.ts` and is unit-tested.
- **Conventions:**
  - World heading 0 = -Z.
  - The pano sphere is an inverted `SphereGeometry`.
  - Compass bearing `c` shows at world heading `270 - R + (c - A)`, where `R` is the sphere rotation and `A` is the picture's `view:azimuth`, the compass direction of the image centre.
- **Entering** a street view faces the POI: `rotationFacing`.
  - When the picture stands on the POI (closer than 25 m), the view uses the POI's `facing` instead. Avenues such as the Champs-Élysées set it.
- **Hopping** to a neighbour keeps north fixed: `rotationKeepingNorth`.
- **Don't apply `pers:pitch`/`pers:roll`.** GoPro Max pictures are already levelled in-camera, so the values would tilt them.
  - If a picture's horizon is tilted, curate a different picture instead.

## Open data
- **Street imagery:** Panoramax, behind the `StreetImageryProvider` interface (`src/imagery/`). No API key.
  - A picture counts as 360° only when it declares it (`field_of_view: 360` or GPano equirectangular) **and** it is about 2:1. The ratio check drops cylindrical strips.
  - Curated picture ids are in `src/data/destinations.json` (`pano`). The app falls back to a live search around `viewpoint`.
  - Search results by bbox are *not* sorted by distance and are capped by `limit`. In dense areas, search small areas.
  - `src/imagery/panoramax.ts` must only use type imports and no TS parameter properties, because Node's type stripping runs it in `curate-panos.mjs`.
  - Some IGN-instance pictures (`panoramax.ign.fr/api/pictures/...`) returned errors. Prefer pictures on the osm-fr and OVH hosts.
- **HD loading:** sizes range from 3 to 18 MB, and some pictures are up to 13888 px wide.
  - They are decoded with `createImageBitmap` straight to ≤ 6144 px using the metadata size (`pano-texture.ts`). Never decode full-size first: it can take ~385 MB on the headset.
  - Textures have no mipmaps.
- **Maps:** IGN Géoplateforme WMTS (aerial and Plan IGN), Etalab 2.0, no key. The tiles are stitched into one canvas texture (`src/geo/tiles.ts`) at the zoom that fits 4096 px. This only covers France; other countries need another `MapTileProvider`.
- **Globe:** NASA Blue Marble from Wikimedia Commons, because `eoimages.gsfc.nasa.gov` was unreachable from here. Borders are Natural Earth 110m.
- **Text:** Wikipedia summaries, baked at build time.
- Every source is credited in `src/ui/credits.ts`, and the photographer and licence show in street view. Keep both.
- **Network:** CORS is open on api.panoramax.xyz, both image hosts, data.geopf.fr and Wikimedia. Node's `fetch` sometimes times out on `panoramax.openstreetmap.fr` from this machine where curl works.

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
