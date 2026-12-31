import { Group, Vector3 } from 'three';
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

// The stock export has no steering joint. Its head bearings define this
// raked axis in model coordinates, above and behind the front axle.
const STEERING_AXIS = new Vector3(0, 1, -0.48).normalize();
const STEERING_PARTS = [
  'Handal_Default', 'polyToCurve4-lib-0', 'polySurface32-lib-0', 'polySurface36-lib-0', 'Crossbar_pad',
  'Headlight', 'New_std_ind', 'pasted__c1_high2_15FBXASC046002Shape-0', 'polySurface197424377973',
  'Front_indicator_housings', 'Front_indicator_collars', 'Front_indicator_bezels',
  'Front_indicator_LEDs', 'Front_indicator_lenses',
  'instrument_cluster_02', 'common_ForksFBXASC032PDFBXASC032190820_GRP',
  'common2_Side5Shape-0', 'common2_Side6Shape-0',
  'common2_Side27Shape-0', 'common2_Side37Shape-0', 'common2_Side39Shape-0',
  'common2_Side40Shape-0', 'common2_Side40Shape-1', 'common2_Side45Shape-0',
  'common2_Side46Shape-0', 'common2_Side49Shape-0', 'common2_Side55Shape-1',
  'common2_Side57Shape-0', 'c1_high2_7Shape-0', 'c1_high2_27Shape-0', 'c1_high2_32Shape-0',
  'c2_low2_31Shape-0', 'c2_low2_47Shape-0',
  'common_saree12Shape-0', 'common_saree11Shape-0',
  'std_C01_Parts_13_102Shape-0', 'std_C01_Parts_13_103Shape-0', 'std_C01_Parts_13_117Shape-0',
  'std_C01_Parts_13_129Shape-0', 'std_C01_Parts_13_129Shape-1',
];

export function mountHunterSteering(root, frontWheel) {
  const steering = new Group();
  steering.name = 'hunter_steering';
  steering.position.set(-0.0015, 0.935, 0.451);
  root.add(steering);
  for (const name of STEERING_PARTS) steering.attach(root.getObjectByName(name));
  steering.attach(frontWheel);
  return steering;
}

export function turnHunterSteering(steering, angle) {
  steering.quaternion.setFromAxisAngle(STEERING_AXIS, angle);
  steering.updateMatrix();
}
