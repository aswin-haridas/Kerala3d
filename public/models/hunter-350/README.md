# Hunter 350 model

The original GLB export is stored using lossless gzip compression, split into four ordered parts.

- Original size: 45,515,828 bytes
- Compressed size: 26,709,079 bytes
- Original SHA-256: `60e65325fefe9ae4aaadf8373b294246225a69841b6fc8eaac868f3e5a517cad`

Use `loadHunter350()` from `src/models/hunter350.js` to load the model in Three.js.

To reconstruct the original GLB locally:

```sh
cat hunter350.glb.gz.part-* | gzip -dc > hunter350.glb
```
