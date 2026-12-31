# AAA-style graphics in the browser

Skip 2D canvas. Use WebGPU, with a WebGL 2 fallback, and physically based rendering (PBR).

Ticked items are already in the game, checked against `main` on 31 December 2026.

## 1. Stack

- [x] Choose the engine: Three.js, for full control over shaders, post-processing and WebGPU

Options considered:

- **PlayCanvas:** best web-native choice. Collaborative editor, WebGPU ready, PBR, 3D Gaussian Splatting, fast load times.
- **Three.js / Babylon.js:** best code-first JS/TS libraries. Full control over custom shaders, post-processing and WebGPU.
- **Unity / Unreal Engine (WebGPU + Wasm):** maximum fidelity, but heavy first downloads. Good for porting existing high-end assets.

## 2. Core rendering

- [x] WebGPU renderer with a WebGL 2 fallback, behind `?renderer=webgpu`
- [ ] Make WebGPU the default. Its start-up is still slower: about 17 s against 6 s at Ambattukavu
- [x] GPU compute shaders for wind, rain and mist (WebGPU only)
- [ ] GPU compute shaders for physics
- [x] PBR materials: metallic/roughness with normal maps
- [x] AO maps on ground and surface materials (WebGPU only)
- [ ] HDRI environment maps. Lighting currently comes from a capture of the game's own sky
- [x] ACES Filmic tone mapping
- [x] Bloom
- [x] SSAO (ambient occlusion)
- [x] SSR (screen-space reflections)
- [x] Light shafts and ground fog
- [ ] True volumetric fog
- [x] `InstancedMesh` for trees and props, so thousands draw in one call

## 3. Asset and load optimisation (critical for web)

- [x] glTF 2.0 / `.glb` for vehicles and traffic
- [x] Convert the BMW E30 from `.obj` to `.glb` (4 MB to 1.9 MB)
- [x] Meshopt geometry compression for the drivable `.glb` cars (57 MB to 19 MB)
- [ ] Meshopt compression for the traffic, people and camp models (about 5 MB)
- [ ] KTX2 / Basis Universal textures, which stay small in video memory and download fast
- [x] Streaming: load low-resolution assets first, then sharper pictures and nearby map squares as players move
- [x] Simpler far-away copies (LOD) of traffic vehicles
- [ ] LOD for landmarks and the player's vehicles
