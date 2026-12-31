# Contributing

You don't need 3D experience to help. Local knowledge of Kochi is just as useful as code. Write in English or Malayalam.

## Ways to help

- **Say what looks wrong.** Open an [issue](https://github.com/aswin-haridas/Kerala3d/issues) with a screenshot and the place name.
- **Send your own photos** of a building, shop or bus stop, so someone can model it. Avoid faces and number plates.
- **Map your area** on [OpenStreetMap](https://www.openstreetmap.org). The roads and many of the buildings here come from it.
- **Write code.** Start with a [good first issue](https://github.com/aswin-haridas/Kerala3d/labels/good%20first%20issue) and comment on it so two people don't do the same work.

## Send a change

1. Fork the repository and make a branch.
2. Run `pnpm install`, then `pnpm dev`.
3. Make one change per pull request.
4. Run `pnpm test` and `pnpm build`.
5. Open a pull request. Add before and after screenshots if it changes how something looks.

For anything large, such as a new area, open an issue first.

## Where things are

| Path | What it does |
|---|---|
| `src/main.js` | Game loop, camera, controls, map |
| `src/drive/car.js`, `src/drive/engine.js` | Car physics and engine sound |
| `src/navigation/` | Full map, minimap, waypoint routing worker and Wasm |
| `src/ui/` | Loading screen, HUD and garage styles |
| `src/render/`, `src/environment/` | Rendering, camera transitions, lighting and weather |
| `src/geometry/`, `src/assets/` | Spatial utilities and asset decoding |
| `src/sound/` | Birds, insects, traffic and trains, all synthesised |
| `src/zones/` | Buildings, roads, metro, trains, plants, traffic |
| `src/world/terrain.js` | Hills, valleys and the level ground under stations and the metro yard |
| `src/world/onGround.js` | Shape and batch helpers that follow the land. `src/geometry/` and `src/render/batch.js` take the ground height as an input |
| `src/world/streaming.js`, `public/tiles/` | Loads the map in 260 m squares |
| `src/world/kerala.js`, `public/kerala/` | Loads the rest of Kerala in 1,040 m squares |
| `scripts/` | Entry points and helpers for generating world and vehicle assets |
| `scripts/watch-tree.mjs` | Shows a folder as a live tree and map: `node scripts/watch-tree.mjs`, then open http://localhost:4777 |
| `docs/architecture/` | Architecture diagram (open the HTML file) and the JSON it is made from |
| `scripts/validation/` | Read-only checks for the packaged Ambattukavu and Thrikkakara map data |
| `scripts/kerala/` | Statewide pack generation, audit and validation |
| `assembly/navigation.ts` | Source for the compiled routing solver |
| `public/` | Runtime assets served at stable URLs |
| `references/` | Survey inputs and source assets used by generators |
| `factory/` | Separate automation, benchmarks and service definitions |

The browser starts at `index.html` and loads `src/main.js` through Vite. Three.js is the runtime dependency. The routing worker and its built Wasm live together in `src/navigation/`. The [web engine notes](docs/web-engines.md) show how to compile the solver when its source changes.

Run `node --test scripts/validation/*.test.mjs` for the local map checks or `node scripts/kerala/check.mjs` for statewide packs. Both read the existing data. The generator scripts write map and asset outputs, so run them only when intentionally rebuilding those outputs. CI builds the site into `dist/` for Cloudflare deployment through Wrangler. Factory services use their own working directory and are separate from the site build.

Distances are in metres. North is negative Z.

## Code style

Use clear names and small functions instead of comments. Add a small test when you add logic that can break.

## Models, photos, sounds and map data

Only add things you made, or that have a licence allowing reuse. Add the source and licence to the README credits. Don't copy from Google Maps, Google Earth or Street View.

Code you contribute is shared under the [MIT licence](LICENSE).
