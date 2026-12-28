# Kerala3D

A 3D drive through Aluva, Periyar River, Companypadi, Pulinchodu, Ambattukavu, Muttom and Kalamassery in Kochi, Kerala, built with Three.js. Drive along NH 544, over the Marthanda Varma and Mangalapuzha twin bridges, and under the Kochi Metro line. The map loads in grid squares around you as you move.

**[Play it in your browser](https://aswin-haridas.github.io/Kerala3d/)**. You need a computer with a keyboard, as there are no touch controls yet.

![The game's red car on a Kochi road beside the metro line](docs/screenshot.jpg)

**Want to help build Kerala in 3D?** Read [how to contribute](CONTRIBUTING.md). Local knowledge counts as much as code.

## Run it

You need [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev
```

| Key | Action |
|---|---|
| W / S, A / D | Drive, steer |
| Space | Handbrake |
| E | Start or stop the engine |
| C | Chase or driver's view |
| M, or click the small map | Full map |
| L | Lighting |
| N, H | Sound, horn |

## Not in this repository

- **The map images used to trace the original area.** `scripts/build-geo.mjs` needs `references/map.png` and `references/road-mask.png` to regenerate the map. The generated map is included, so the game runs without them.

## What is real

Roads, railway, metro line, river and many building footprints come from OpenStreetMap. Houses that fill the gaps, building looks and trees are invented.

Hills and valleys follow satellite elevation, sampled about every 30 m, with treetops and roofs filtered out. The land is levelled under the metro stations, the metro yard and the railway station, and eased along the highway and railway. `scripts/build-elevation.mjs` rebuilds `src/elevation.json`.

## Licence and credits

The code is under the [MIT licence](LICENSE). The map data, textures, sound and car model keep their own licences:

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. This covers `references/osm*.json`, `src/geo.json` and `public/tiles/`.
- Elevation from NASA/USGS SRTM, public domain, through [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). This covers `src/elevation.json`.
- Surface textures from [Poly Haven](https://polyhaven.com), CC0.
- Engine start cut from [Car, BMW M6, Start, Idle, Accelerate](https://freesound.org/s/478597/) by Kinoton on Freesound, CC0.
- [BMW M3 Coupe (E30) 1986](https://sketchfab.com/3d-models/bmw-m3-coupe-e30-1986-8fa21fe97a6042a2a09e0b09fd546b91) by Lexyc16, licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Non-commercial use only. The file is compressed, and the game recolours it and turns its wheels and steering wheel. This covers `public/models/bmw-e30/`.
- Articulated traffic models (Tuk-Tuk, 1980s Hatchback, Moped, Off-Road 4x4) from [Grab3D](https://grab3d.com/), CC0 1.0.
- Articulated City Bus and 6-Wheel Cargo Truck from [kayquer/kit-cidade-lowpoly](https://github.com/kayquer/kit-cidade-lowpoly), CC0 1.0.
