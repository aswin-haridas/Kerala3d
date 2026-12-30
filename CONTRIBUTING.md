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
| `src/car.js`, `src/engine.js` | Car physics and engine sound |
| `src/sound/` | Birds, insects, traffic and trains, all synthesised |
| `src/zones/` | Buildings, roads, metro, trains, plants, traffic |
| `src/terrain.js` | Hills, valleys and the level ground under stations and the metro yard |
| `src/streaming.js`, `public/tiles/` | Loads the map in 260 m squares |
| `src/kerala.js`, `public/kerala/` | Loads the rest of Kerala in 1,040 m squares |
| `scripts/` | Turns OpenStreetMap data into the game's map |

Distances are in metres. North is negative Z.

## Code style

Use clear names and small functions instead of comments. Add a small test when you add logic that can break.

## Models, photos, sounds and map data

Only add things you made, or that have a licence allowing reuse. Add the source and licence to the README credits. Don't copy from Google Maps, Google Earth or Street View.

Code you contribute is shared under the [MIT licence](LICENSE).
