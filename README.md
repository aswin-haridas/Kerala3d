# Kerala3D

A 3D drive through Aluva, Periyar River, Companypadi, Pulinchodu, Ambattukavu, Muttom and Kalamassery in Kochi, Kerala, built with Three.js. Drive along NH 544 and Aluva town roads with live traffic, over the Marthanda Varma and Mangalapuzha twin bridges, and under the Kochi Metro line. Switch between Morning, Sunset, Evening and **Kerala Monsoon** rain, toggle **Maha Shivaratri festive lights** along Aluva Manappuram and the Mahadeva Temple ghats, or swap vehicles on the fly. Take Seaport Airport Road and Pipeline Road between Bharata Mata College and Kunnatheri. The map includes a 3 km radius around Ombrulla Building in Thrikkakara. Each 260 m square stores buildings and trees. The game builds road meshes for nearby squares from shared road centre lines, preloads up to six seconds ahead and unloads distant scenery. See the [web engine comparison](docs/web-engines.md).

**[Play it in your browser](https://kerala3d.chipped-falcon-67f.workers.dev/)**. Turn your sound on: koels, crickets, horns and trains come from where they are in the scene. It is a desktop game played with the keyboard or a controller.

![The game's red car on a Kochi road beside the metro line](docs/screenshot.jpg)

**Want to help build Kerala in 3D?** Read [how to contribute](CONTRIBUTING.md). Local knowledge counts as much as code.

## Run it

You need [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev
```

On the dev server, press **Shift+O** or open `/?profiler` to show the in-game profiler. It reports frame intervals against a 60 Hz budget, CPU time for driving, traffic, scene updates and 3D rendering, plus Three.js draw calls and resource counts. Render timings measure CPU work. The profiler is excluded from production builds.

| Key | Action |
|---|---|
| W / S, A / D | Drive, steer |
| Space | Handbrake |
| E | Start or stop the engine |
| R, or the button that appears | Set an overturned vehicle back on its wheels (off-road) |
| Hold the left mouse button and move | Look around, including up |
| C | Chase or driver's view |
| M, or click the small map | Full map |
| Click the full map or choose a destination | Set a waypoint, then choose **Fast travel** to go straight to the nearest road, anywhere in Kerala. Turn-by-turn directions cover Kochi and Aluva only. Drag to pan, scroll to zoom, or use Clear to stop guidance. |
| F | Save a photo |
| L | Jump to morning, sunset, evening or a monsoon storm |
| N, H | Sound, horn (nearby traffic reacts) |
| Vehicle button | Switch between BMW E30, Suzuki Zen, Suzuki Eeco, Mahindra Thar, Hunter 350, Lancer Evo III, Mercedes 560 SEL, McLaren P1 GTR &amp; VW Kombi |
| Esc, P | Menu screen (change vehicle, sound, camera, lighting) |

A controller works too, in any browser that reports it with the standard layout (most Xbox, PlayStation and Switch pads). Press any button to wake it up. The names below are for an Xbox pad.

| Controller | Driving | Full map | Menu |
|---|---|---|---|
| Left stick | Steer | Move the map | Move |
| Right stick | Look around | | |
| RT / LT | Accelerate / brake and reverse | Zoom in / out | |
| A | Handbrake | Set a waypoint at the centre | Choose |
| B | Horn | Close | Back |
| X | Start or stop the engine | Fast travel | |
| Y | Chase or driver's view | Clear the waypoint | |
| LB / RB | Set the vehicle upright / save a photo | | |
| View / Menu | Full map / garage | Close / garage | Menu closes it |

## Traffic drivers

A 116-weight neural network chooses the speed of all traffic, trekkers' jeeps and trains. It runs in the browser on every frame; `POST /api/decide` runs the same model on Cloudflare. `node scripts/train-drivers.mjs` retrains it in about 30 seconds. A fixed braking limit in `src/drive/trafficFlow.js` overrules it before a collision.

## Weather and time

One minute of driving advances the clock by one hour. Each game day brings the next season, cycling through summer, southwest monsoon, northeast monsoon and winter. Open **Environment** to cycle seasons manually. The new forecast blends in over the remaining game hour. The **Monsoon** shortcut starts a storm immediately at 10 AM in the southwest monsoon.

The lowlands, urban areas and Periyar river corridor have separate forecasts. Crossing a boundary changes the forecast immediately while the sky and rainfall continue from their current levels. Roads dry gradually after rain. Pausing freezes the clock, and the car autosave includes the current weather.

## Hills, beaches and off-road driving

Choose **Kolukkumalai**, **Munnar Basecamp** or **Munnar** from the full map's destination list, then **Fast travel**. The land everywhere in Kerala uses real surveyed heights, from the beaches to the high ranges. In steep or high country every car gets raycast suspension on each wheel. Around Kolukkumalai the mapped lanes are rutted dirt tracks with patches of deep mud. Asphalt, dirt and mud each change grip, rolling resistance and how far the wheels sink; the values are in `SURFACES` in `src/offroad/mountains.js`. `python scripts/build-heights.py <folder>` rebuilds `public/heights` and `src/offroad/hills.json`; its first lines say which files the folder needs. Rebuild it after changing the edges of a hand-built place in `src/offroad/flats.json`.

The hills carry grass that moves in the wind, trees, boulders and bare rock on the steepest slopes. Where these stand is invented; the ground colour comes from the satellite picture.

The basecamp stands on level ground beside the Kolukkumalai track, with tents, a campfire and a cook shelter. Other trekkers drive the tracks in Thars. The camp is invented.

**View distance** is in the pause menu under Environment. **Auto** picks Low, Medium or High from the computer's graphics chip, processor cores and memory. Choose Low if the game still runs slowly.

**Frame rate limit**, in the same place, starts at 60 FPS. On a faster monitor this lowers graphics load, heat and fan noise. The game also reduces its render resolution after repeated missed 60 Hz frames, down to 35%, then restores it gradually once performance stabilizes. Computers identified as low end start at a reduced resolution. If Auto still misses its frame budget at 35% render resolution, it lowers scenery distance, disables shadows and pauses the costly screen-space effects until a view distance is chosen again.

In the driver's view every car has a working **rear-view mirror**. It draws the road behind a second time, so turn it off in the same menu if that slows the game down. The bike has none.

## Not in this repository

- **The map images used to trace the original area.** `scripts/build-geo.mjs` needs `references/map.png` and `references/road-mask.png` to regenerate the map. The generated map is included, so the game runs without them.

## Rebuild the Thrikkakara extension

The extension uses `references/osm-bmc.json`, `references/osm-ombrulla.json` and the generated Ambattukavu map from the preceding revision. It can be rebuilt without the original map images. ImageMagick is required.

```bash
git worktree add --detach ../kerala3d-base 7011775
node scripts/build-bmc.mjs ../kerala3d-base
node scripts/build-elevation.mjs
```

## What is real

Roads, railway, metro line, river and many building footprints come from OpenStreetMap. Houses that fill the gaps, building looks and trees are invented.

Outside the detailed Kochi and Aluva area, the rest of Kerala has only the roads and building footprints mapped in OpenStreetMap. The land follows satellite elevation with a height every 50 m, and eases to level around the hand-built places. On the coastal plain, palms hide the ground from the satellite, so heights there are lowered by an estimate. The shoreline comes from the same survey, kept clear of mapped roads and buildings; every open shore is drawn as a sandy beach. Forty dams stand where they do in life, with their real length, height, type and full lake; the shape of each one is built from its type, and which gates and towers it has is partly invented. The survey smears a dam into its valley, so the valley is cut back to the dam's published height. `scripts/build-dams.py`, then `scripts/build-heights.py`, rebuilds them. Beaches, viewpoints, waterfalls, lighthouses and four landmarks also stand at their mapped places. Their sizes follow published figures where there are any, but their shapes are simple models built in code. Other temples, forts and museums in the destination list are only places to jump to. `scripts/build-sights.py`, then `scripts/build-heights.py`, rebuilds them. `scripts/build-road-overview.py` and `scripts/build-map-names.py` make the full map's main roads, district borders and names, so run the first again after rebuilding the Kerala packs. Small bumps, ruts, mud and which lanes are unpaved are invented. `scripts/kerala/build.sh` rebuilds that data; it needs Linux, `osmium-tool` and Python 3. `node scripts/kerala/check.mjs` checks every pack.

In the detailed area, hills and valleys follow satellite elevation, sampled about every 30 m, with treetops and roofs filtered out. The land is levelled under the metro stations, the metro yard and the railway station, and eased along the highway and railway. `scripts/build-elevation.mjs` rebuilds `src/world/elevation.json`.

## Licence and credits

The code is under the [MIT licence](LICENSE). The map data, textures, sound and car model keep their own licences:

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. This covers `references/osm*.json`, `src/world/geo.json`, `public/tiles/`, `src/world/kerala.json`, `src/dams/*.json`, `src/sights/sights.json` and `public/kerala/`.
- The full map uses satellite imagery from the [Google Maps JavaScript API](https://developers.google.com/maps/documentation/javascript). The key is in `src/navigation/googleMap.js`. If Google can't be reached or refuses the key, the map uses the less detailed Sentinel-2 imagery below.
- Driving terrain, and the full map when Google is unavailable, use satellite imagery from [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (contains modified Copernicus Sentinel data 2016), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It loads from EOX's tile service as you play.
- Elevation from NASA/USGS SRTM, public domain, through [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). This covers `src/world/elevation.json` and `public/heights`.
- Surface textures from [Poly Haven](https://polyhaven.com), CC0.
- Engine start cut from [Car, BMW M6, Start, Idle, Accelerate](https://freesound.org/s/478597/) by Kinoton on Freesound, CC0.
- [BMW M3 Coupe (E30) 1986](https://sketchfab.com/3d-models/bmw-m3-coupe-e30-1986-8fa21fe97a6042a2a09e0b09fd546b91) by Lexyc16, licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Non-commercial use only. The file is converted to `.glb` and compressed, and the game recolours it and turns its wheels and steering wheel. This covers `public/models/bmw-e30/`.
- [Maruti Suzuki Zen x Outlaw Project](https://sketchfab.com/3d-models/maruti-suzuki-zen-x-outlaw-project-52d9638214c74b358ce6857279670030) by [Subin](https://sketchfab.com/subink), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [2024 Maruti Suzuki Eeco](https://sketchfab.com/3d-models/2024-maruti-suzuki-eeco-6d1931e262534c96a096b2d18bbc54b9) by [BHP3D](https://sketchfab.com/BHP3D), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [2013 Suzuki WagonR](https://sketchfab.com/3d-models/2013-suzuki-wagonr-71112627f42342099ff95b59e7532663) by [BHP3D](https://sketchfab.com/BHP3D), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [mahindra thar 21](https://sketchfab.com/3d-models/mahindra-thar-21-8ab527343d60409d8dfca049396fb096) by [MattDoesBlender](https://sketchfab.com/MattDoesBlender), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Non-commercial use only. `scripts/pack-vehicles.mjs` halves its triangles, recolours it and drops two windscreen stickers and an emblem. The modified file in `public/models/thar/` keeps the same licence.
- [1995 Mitsubishi Lancer Evolution III GSR Edition](https://sketchfab.com/3d-models/1995-mitsubishi-lancer-evolution-iii-gsr-edition-edaa8c9958604592ba95312cba01cab2) by [Ddiaz Design](https://sketchfab.com/ddiaz-design), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Non-commercial use only. `scripts/pack-vehicles.mjs` merges its parts and simplifies its glass. The modified file in `public/models/evo3/` keeps the same licence.
- The Zen, Eeco, Thar, Evo III, Mercedes, McLaren and Kombi files are also compressed. Do the same to a new car with `pnpm dlx @gltf-transform/cli@4.5.1 meshopt in.glb out.glb --level medium --quantize-normal 12`.
- Traffic and camp models: [TATA 2515](https://sketchfab.com/3d-models/be4e08a68a0441f8a41619c3abd73a3a) by danieljorge435, [Generic Town Bus](https://sketchfab.com/3d-models/14fe03d792914d51b6c6250b393c44fd) by own.guest, [Pulsar 135 Ls 2](https://sketchfab.com/3d-models/accbf2048c9344718791588b70d2ebf8) by e-restrepo1114, [Vespa SS180 v091](https://sketchfab.com/3d-models/eada9dfb586b4f638282935c0eacc963) by graphix, [Auto Rikshaw](https://sketchfab.com/3d-models/bb66fedb7b4a4abfa81033342febf6a8) by rgbguy, [Modern Camping Tent](https://sketchfab.com/3d-models/3f624d58d582430595179bdf9a156be3) by Guy in a Poncho. All licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), obtained through [Objaverse](https://huggingface.co/datasets/allenai/objaverse), then simplified, recoloured and packed. The Eeco, Zen and Thar in traffic are reduced copies of the models above and keep their licences, so the Thar is for non-commercial use only. This covers `public/models/traffic/` and `public/models/camp/`.
- Traffic riders from the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), © 2020 Microsoft, [MIT licence](public/models/people/LICENSE.txt). They are simplified and their movement is baked. This covers `public/models/people/`.

### Test Clef-2 autopilot

Run `pnpm build`, then `pnpm dlx wrangler dev --var CLEF_TEST:1 --port 18937` with a Cloudflare login that can use Workers AI. If Wrangler lists multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` to the value in `.github/workflows/site.yml`. Open http://localhost:18937/?autopilot=clef in the driving view. Remote inference uses Cloudflare quota. Keep CLEF_TEST off on public deployments as the test endpoint has no authentication.

With `?autopilot=clef`, your car starts automatically. Press G or click the status button to toggle. Steering, pedals or the handbrake return control to you. Clef chooses acceleration, coasting or braking once per second. Local steering follows nearby mapped roads and local braking checks obstacles. The car coasts when decisions expire after 1.5 seconds. This test does not plan routes or navigate every junction.

Use `?autopilot=traffic` instead to test one visible traffic vehicle while driving manually.

In browser devtools, use `copy(JSON.stringify(window.clefPilot.samples))` to save the latest 1,000 observations and model answers before reloading. These are proposed actions before local limits, for later evaluation. No training runs automatically.
