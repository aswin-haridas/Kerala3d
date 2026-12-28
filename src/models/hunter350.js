import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const PARTS = ['aa', 'ab', 'ac', 'ad'];

/**
 * Load the Hunter 350 from losslessly compressed model parts.
 * The decompressed GLB is identical to the original export.
 */
export async function loadHunter350(base = './models/hunter-350/') {
  const parts = await Promise.all(PARTS.map(async (part) => {
    const url = new URL(`hunter350.glb.gz.part-${part}`, new URL(base, document.baseURI));
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load Hunter 350 model part: ${response.status}`);
    return response.arrayBuffer();
  }));
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
  const glb = await new Response(stream).arrayBuffer();
  return new GLTFLoader().parseAsync(glb, new URL(base, document.baseURI).href);
}
