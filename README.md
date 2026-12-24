# Kerala3D

A 3D drive through Ambattukavu, Muttom and Kalamassery in Kochi, Kerala, built with Three.js. Walk around or drive along NH 544, under the Kochi Metro line. The map loads in grid squares around you as you move.

## Run it

```bash
pnpm install
pnpm dev
```

| Key | Action |
|---|---|
| W / S, A / D | Drive, steer |
| Space | Handbrake |
| C | Chase or driver's view |
| V | Walk or drive |
| M | Map |
| L | Lighting |
| N, H | Sound, horn |

## Not in this repository

- **The BMW M3 E30 model.** Its licence is unconfirmed, so it is left out and an auto rickshaw takes its place. To use the car, put `m3-e30.obj` and its `textures` folder in `public/models/bmw-e30/`.
- **The auto rickshaw model used in traffic.** Its source is unconfirmed too, so simpler built-in rickshaws drive instead. It belongs at `public/models/tuktuk/indian-auto-rickshaw.glb`.
- **The map images used to trace the original area.** `scripts/build-geo.mjs` needs `references/map.png` and `references/road-mask.png` to regenerate the map. The generated map is included, so the game runs without them.

## What is real

Roads, railway, metro line, river and many building footprints come from OpenStreetMap. Houses that fill the gaps, building looks and trees are invented.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. This covers `references/osm*.json`, `src/geo.json` and `public/tiles/`.
- Surface textures from [Poly Haven](https://polyhaven.com), CC0.
