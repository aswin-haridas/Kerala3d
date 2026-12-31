# Web engines for Kerala3D

Keep Three.js for the driving scene. The current game generates roads, trees and buildings in streamed tiles, batches repeated objects and uses a custom depth and lighting pipeline. Replacing the engine would require rebuilding those systems before we could compare frame times on the same route.

| Engine | Fit for this game | Trade-off |
| --- | --- | --- |
| [Three.js](https://threejs.org/docs/pages/WebGPURenderer.html) | Existing Three.js WebGL world, camera, materials and instanced route markers. WebGPURenderer supports a WebGL 2 fallback. | The WebGPU port runs behind a flag, so each custom shader exists in GLSL and TSL. See the results below. |
| [Babylon.js](https://www.babylonjs.com/games/) | WebGL and WebGPU with integrated tooling and Havok physics. Strong candidate for a new driving game with suspension and rigid bodies. | Switching would require porting the scene and reconciling vehicle physics with the current collision and handling tests. |
| [PlayCanvas](https://github.com/playcanvas/engine) | WebGPU, WebGL 2 and clustered lighting suit a city scene with many night lights. | The current procedural tile and material code uses Three.js objects directly. A prototype should measure a dense junction before any migration. |
| [PixiJS](https://pixijs.com/8.x/guides/components/renderers) | GPU-accelerated 2D maps with many labels, sprites or animated traffic icons. | The current minimap draws one image and a modest number of markers. A second scene graph adds overhead for that workload. |
| [Phaser](https://github.com/phaserjs/phaser) | A 2D driving mode could use its scenes, input and sprite systems. | Its primary focus is 2D. The existing 3D road geometry and depth effects would still need a 3D renderer. |

## Navigation implementation

A Web Worker builds a graph from the playable lane samples and both highway carriageways. The WebAssembly solver computes shortest distances from a selected road point. It reuses those results as the driver moves. The road network uses proximity and height to infer connections. It does not model every turn restriction, one-way rule or obstacle. Distances include the approaches to the nearest road samples. The HUD labels a direct distance when no path is available.

WebGL draws instanced guidance dots during driving. The full map uses WebGPU to expand route segments into a constant-width strip on supported devices. A Canvas 2D overlay handles unavailable adapters and device loss. The minimap uses Canvas 2D and the browser saves the waypoint in local storage.

Rebuild the checked-in solver after editing its AssemblyScript source with the following command.

```sh
pnpm --package=assemblyscript@0.28.21 dlx asc assembly/navigation.ts --runtime stub --optimize -o src/navigation/navigation.wasm
```

For a future renderer comparison, replay the same saved poses at Ambattukavu, the NH 544 flyover and the college approach. Compare cold startup, route calculation latency, median and 95th-percentile frame time, and GPU memory at the same resolution.

## WebGL baseline

Apple M4, 1920×1080, medium view distance, 200 frames per scene of the production build. Each frame waits for the GPU to finish, so the numbers are full frame cost and not what the display shows.

| Place | Sky | Median ms | 95th percentile ms | CPU ms | Draw calls |
| --- | --- | --- | --- | --- | --- |
| Ambattukavu | day | 29.3 | 33.4 | 8.2 | 1843 |
| Ambattukavu | night | 28.3 | 33.0 | 7.7 | 1784 |
| Ambattukavu | rain | 26.2 | 32.8 | 6.9 | 1412 |
| NH 544 flyover | day | 25.3 | 32.4 | 6.2 | 1910 |
| NH 544 flyover | night | 26.4 | 34.0 | 6.5 | 1623 |
| NH 544 flyover | rain | 24.3 | 32.3 | 5.4 | 1279 |
| College approach | day | 25.6 | 33.5 | 6.4 | 1645 |
| College approach | night | 24.6 | 30.9 | 6.0 | 1507 |
| College approach | rain | 24.2 | 30.5 | 5.0 | 1143 |
| Periyar bridge | day | 28.0 | 33.5 | 8.2 | 1731 |
| Periyar bridge | night | 26.7 | 33.0 | 7.9 | 1748 |
| Periyar bridge | rain | 26.4 | 33.3 | 7.1 | 1341 |

Repeat it with a Chromium-based browser against a served build.

```sh
BROWSER_PATH="/path/to/browser" node scripts/compare-renderers.mjs --url http://localhost:4173/ --out /tmp/renderers --renderers webgl,webgpu,fallback
```

## WebGPU renderer

`?renderer=webgpu` draws the game with Three.js `WebGPURenderer`. Add `&backend=webgl` to force its WebGL 2 fallback. Without the flag the game uses `WebGLRenderer` and does not download the extra code.

The table shows median / 95th-percentile frame time in milliseconds on an Apple M4 at 1920×1080. Each scene ran once: 300 frames for WebGL and WebGPU, 200 for the fallback and for fog. The WebGPU and fallback figures include the added effects.

| Place | Sky | WebGL | WebGPU | WebGL 2 fallback | Draw calls |
| --- | --- | --- | --- | --- | --- |
| Ambattukavu | day | 30.4 / 32.8 | 29.8 / 36.6 | 32.1 / 37.4 | 1842 |
| Ambattukavu | night | 27.4 / 32.6 | 28.8 / 35.7 | not run | 1786 |
| Ambattukavu | rain | 26.2 / 32.2 | 26.4 / 29.9 | 30.9 / 34.4 | 1418 |
| NH 544 flyover | day | 28.9 / 32.3 | 29.4 / 36.9 | 32.4 / 37.3 | 1823 |
| NH 544 flyover | night | 28.3 / 32.6 | 26.6 / 31.6 | not run | 1628 |
| NH 544 flyover | rain | 26.9 / 32.7 | 19.0 / 27.0 | 29.0 / 33.9 | 1285 |
| College approach | day | 25.7 / 33.0 | 21.7 / 26.3 | 31.6 / 35.6 | 1643 |
| College approach | night | 28.1 / 33.4 | 19.8 / 26.0 | not run | 1507 |
| College approach | rain | 26.1 / 32.3 | 17.8 / 20.2 | 26.4 / 32.1 | 1143 |
| College approach | fog | 24.7 / 31.8 | 17.3 / 21.7 | not run | 966 |
| Periyar bridge | day | 29.9 / 33.7 | 26.6 / 31.2 | 32.4 / 36.8 | 1737 |
| Periyar bridge | night | 27.0 / 33.9 | 25.4 / 30.5 | not run | 1749 |
| Periyar bridge | rain | 27.3 / 33.1 | 24.6 / 29.4 | 30.5 / 33.8 | 1344 |

Across the twelve day, night and rain scenes the median averages 27.7 ms on WebGL and 24.7 ms on WebGPU. WebGPU has the worse 95th percentile at Ambattukavu by day and night and at the flyover by day. The fallback is slower than `WebGLRenderer` in every scene measured. Most starts took 5 to 6 seconds on both, but WebGPU had starts of 8, 10 and 17 seconds.

Keep WebGL as the default for now. Before switching, repeat the comparison on a Windows or Android device and find the cause of the slow starts. Devices without WebGPU should stay on `WebGLRenderer`, not on the fallback.

WebGPU adds a compute-driven wind grid, compute-driven rain and mist, ambient occlusion from the surface height maps, ground fog that thins with height, and screen-space reflections on water and glass. Both renderers light the scene from the generated sky.

The first sky capture on WebGL has no clouds because the cloud noise is not drawn yet. Its ground stays darker than on WebGPU until the next game hour. After that the two match to within about 1%.

The shaders exist twice, as GLSL beside each material and as TSL in `src/render/nodes/`. A change to one needs the same change in the other until one renderer is removed.
