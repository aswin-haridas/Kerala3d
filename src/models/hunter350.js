import { Group } from 'three';
import { separateWheelMesh } from '../drive/wheels.js';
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


// The export uses one coordinate system for the entire bike. Several tyre
// overlays span both axles, while the rims and brake rotors are separate meshes.
export function groupHunterWheels(root) {
  const rear = new Group();
  const front = new Group();
  rear.name = 'wheel_rear';
  front.name = 'wheel_front';
  root.add(rear, front);

  const combined = ['TYRE_DecalShape-0', 'TYRE_DecalShape-1', 'polySurface94Shape-0'];
  const frontParts = ['tyer_frandShape-0', 'polySurface4245Shape-0', 'std_C01_Parts_13_101Shape-0',
    'std_C01_Parts_13_127Shape-0', 'std_C01_Parts_13_128Shape-0', 'std_C01_Parts_13_128Shape-1'];
  const rearParts = ['polySurface89Shape-0', 'polySurface4245188Shape-0', 'std_C01_Parts_13_133Shape-0',
    'std_C01_Parts_13_134Shape-0', 'std_C01_Parts_13_136Shape-0', 'std_C01_Parts_13_137Shape-0',
    'std_C01_Parts_13_138Shape-0', 'std_C01_Parts_13_138Shape-1'];
  for (const name of combined) {
    const mesh = root.getObjectByName(name);
    if (mesh) separateWheelMesh(mesh, 2, 0, rear, front);
  }
  for (const [wheel, names] of [[front, frontParts], [rear, rearParts]]) {
    for (const name of names) {
      const part = root.getObjectByName(name);
      if (part) wheel.attach(part);
    }
  }
}
