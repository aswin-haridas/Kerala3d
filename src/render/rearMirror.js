import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const GLASS = { width: 0.25, height: 0.0625 };
const PIXELS = { width: 768, height: 192 };
const FIELD = 15; // degrees up and down; about 55 across
const FRAMES_PER_PICTURE = 2;
const FROM_EYE = { inward: 0.62, up: 0.16, ahead: 0.52 };

/** Where the mirror hangs: by the top of the windscreen, most of the way from the driver to the middle of the car. */
export const mirrorPlace = ([x, y, z]) => [x * (1 - FROM_EYE.inward), y + FROM_EYE.up, z + FROM_EYE.ahead];

function createMesh(texture) {
  const glass = new THREE.MeshBasicMaterial({ map: texture, fog: false });
  glass.onBeforeCompile = (shader) => {
    // 2 means lit by direct light alone, so the cabin does not darken the picture.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.a = 2.0;');
  };
  const plastic = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.7 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(GLASS.width, GLASS.height), glass);
  const back = new THREE.Mesh(new RoundedBoxGeometry(GLASS.width + 0.016, GLASS.height + 0.016, 0.022, 3, 0.01), plastic);
  back.position.z = -0.0115;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.07, 10), plastic);
  stem.position.set(0, GLASS.height / 2 + 0.03, -0.02);
  const mesh = new THREE.Group();
  mesh.add(face, back, stem);
  return mesh;
}

/** A rear-view mirror inside the car. `seat` is the group the driver's eye is measured in, and `hidden` lists what the mirror leaves out. */
export function createRearMirror({ renderer, scene, camera, seat, hidden }) {
  const target = new THREE.WebGLRenderTarget(PIXELS.width, PIXELS.height, { type: THREE.HalfFloatType, samples: 4 });
  target.texture.repeat.x = -1; // left and right swap in a mirror
  target.texture.offset.x = 1;
  const mesh = createMesh(target.texture);
  mesh.visible = false;
  const rear = new THREE.PerspectiveCamera(FIELD, PIXELS.width / PIXELS.height, 0.1, camera.far);
  rear.layers.mask = camera.layers.mask;
  rear.userData.skipsReflections = true;
  seat.add(mesh, rear);
  let frame = 0;

  function drawPicture() {
    const left = hidden().filter((object) => object.visible);
    const { autoUpdate } = renderer.shadowMap;
    const before = renderer.getRenderTarget();
    left.push(mesh);
    if (rear.far !== camera.far) {
      rear.far = camera.far;
      rear.updateProjectionMatrix();
    }
    for (const object of left) object.visible = false;
    renderer.shadowMap.autoUpdate = false; // the main picture draws the shadows
    renderer.setRenderTarget(target);
    renderer.render(scene, rear);
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = autoUpdate;
    for (const object of left) object.visible = true;
  }

  return {
    /** Places the mirror for a driver's eye, over the car's own mirror if it has one, and its camera at the back of a vehicle this long. */
    fit(eye, length, place = mirrorPlace(eye)) {
      mesh.position.set(...place);
      mesh.rotation.y = Math.PI + Math.atan2(mesh.position.x - eye[0], mesh.position.z - eye[2]) / 2; // between the driver and the road behind
      rear.position.set(0, Math.min(eye[1], 1.25), -length / 2 - 0.1);
      frame = 0;
    },
    update(isOn) {
      mesh.visible = isOn;
      if (!isOn) frame = 0;
      else if (frame++ % FRAMES_PER_PICTURE === 0) drawPicture();
    },
  };
}
