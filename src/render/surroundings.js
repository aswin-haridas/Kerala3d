import * as THREE from 'three';
import { nodes } from './nodes.js';

const RIM = 9;
const SEGMENTS = 96;
const GROUND_SHADE = [0.2, 0.19, 0.15];
const TREE_SHADE = [0.045, 0.06, 0.025];
const REFLECTION_GAIN = 3.2;

// The sky lights matt surfaces far too strongly at the level that suits mirrors, so shiny reflections get their own level.
if (!nodes) {
  const chunk = 'envmap_physical_pars_fragment';
  THREE.ShaderChunk[chunk] = THREE.ShaderChunk[chunk].replace(
    /(vec3 getIBLRadiance\([^]*?envMapColor\.rgb \* envMapIntensity)/,
    `$1 * ${REFLECTION_GAIN.toFixed(1)}`,
  );
}

/** How bright sunlit ground looks: what the sun sends down, spread evenly, plus some sky. */
export function groundRadiance(sunColor, sunIntensity, sunHeight, skyIntensity) {
  const direct = sunIntensity * Math.max(0, sunHeight) / Math.PI;
  return [sunColor.r, sunColor.g, sunColor.b].map((part) => part * direct + skyIntensity / Math.PI);
}

/** Tree tops around the horizon, from -1 to 1 along the ring, never repeating evenly. */
export function treelineHeight(turn) {
  const angle = turn * Math.PI * 2;
  return 0.5 + 0.22 * Math.sin(angle * 5 + 1) + 0.16 * Math.sin(angle * 13 + 2) + 0.12 * Math.sin(angle * 31);
}

/** Ground and a line of trees for the reflection picture, so cars and windows mirror more than empty sky. */
export function createSurroundings() {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(RIM, 32).rotateX(-Math.PI / 2).translate(0, -0.35, 0), new THREE.MeshBasicMaterial());
  const ring = new THREE.CylinderGeometry(RIM - 0.5, RIM - 0.5, 1, SEGMENTS, 1, true);
  const { position } = ring.attributes;
  for (let i = 0; i < position.count; i++) {
    const turn = (i % (SEGMENTS + 1)) / SEGMENTS;
    position.setY(i, position.getY(i) > 0 ? treelineHeight(turn) : -1);
  }
  const trees = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const group = new THREE.Group();
  group.add(ground, trees);
  return {
    group,
    light(...sunlight) {
      const [r, g, b] = groundRadiance(...sunlight);
      ground.material.color.setRGB(r * GROUND_SHADE[0], g * GROUND_SHADE[1], b * GROUND_SHADE[2]);
      trees.material.color.setRGB(r * TREE_SHADE[0], g * TREE_SHADE[1], b * TREE_SHADE[2]);
    },
  };
}
