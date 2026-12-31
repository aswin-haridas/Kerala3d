# Web engines for Kerala3D

Keep Three.js for the driving scene. The current game generates roads, trees and buildings in streamed tiles, batches repeated objects and uses a custom depth and lighting pipeline. Replacing the engine would require rebuilding those systems before we could compare frame times on the same route.

| Engine | Fit for this game | Trade-off |
| --- | --- | --- |
| [Three.js](https://threejs.org/docs/pages/WebGPURenderer.html) | Existing Three.js WebGL world, camera, materials and instanced route markers. WebGPURenderer supports a WebGL 2 fallback. | A complete WebGPU port needs a separate pass over GLSL materials and EffectComposer. Validate the depth, bloom and terrain passes before switching. |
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

For a future renderer comparison, replay the same saved poses at Ambattukavu, the NH 544 flyover and the college approach. Compare cold startup, route calculation latency, median and 95th-percentile frame time, and GPU memory at the same resolution. No cross-engine performance benchmark has been run.
