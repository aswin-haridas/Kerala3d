import * as THREE from 'three';
import { createRandom } from '../geometry/shapes.js';
import { foliageWind } from './plants.js';
import { groundHeight, surfaceHeight } from './roads.js';
import { nodes } from '../render/nodes.js';

const CAPACITY = 320;
const LIFETIME = 0.27;

export function createWeatherEffects(scene) {
  // One draw for all impacts. Sample the road only when a drop lands so
  // expanding crowns stay fixed to the world while the camera moves.
  const geometry = new THREE.CylinderGeometry(1, 0.55, 1, 9, 1, true);
  geometry.translate(0, 0.5, 0);
  const births = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY).fill(-1), 1);
  geometry.setAttribute('birth', births.setUsage(THREE.DynamicDrawUsage));
  const look = {
    uniforms: { time: { value: 0 }, tint: { value: new THREE.Color(0.75, 0.79, 0.82) } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      attribute float birth;
      uniform float time;
      varying float opacity;
      void main() {
        float age = clamp((time - birth) / ${LIFETIME}, 0.0, 1.0);
        vec3 p = position;
        p.xz *= 0.012 + 0.07 * age;
        p.y *= 0.01 + 0.2 * age * (1.0 - age);
        opacity = 0.48 * (1.0 - age) * (1.0 - position.y * 0.75);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      varying float opacity;
      void main() {
        gl_FragColor = vec4(tint, opacity);
      }`,
  };
  const material = nodes ? nodes.airMaterial('splashes', look, { lifetime: LIFETIME }) : new THREE.ShaderMaterial(look);
  const splashes = new THREE.InstancedMesh(geometry, material, CAPACITY);
  splashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  splashes.name = 'rain-impacts';
  splashes.frustumCulled = false;
  splashes.visible = false;
  scene.add(splashes);

  const random = createRandom(317);
  const matrix = new THREE.Matrix4();
  let previous = 0;
  let pending = 0;
  let index = 0;

  return {
    update(time, camera, mapView, wind, rain) {
      foliageWind.value = 0.45 + wind * 2.8;
      const delta = Math.min(0.08, time - previous);
      previous = time;
      splashes.visible = !mapView && rain > 0.01;
      if (!splashes.visible) return;

      material.uniforms.time.value = time;
      pending += delta * rain * 1100;
      if (pending < 1) return;
      const { x, z } = camera.position;
      while (pending >= 1) {
        pending--;
        const radius = 1.5 + 12 * random() ** 0.7;
        const angle = random() * Math.PI * 2;
        const px = x + radius * Math.cos(angle);
        const pz = z + radius * Math.sin(angle);
        const y = groundHeight(px, pz, Infinity) + surfaceHeight(px, pz);
        splashes.setMatrixAt(index, matrix.makeTranslation(px, y + 0.016, pz));
        births.setX(index, time - random() * delta);
        index = (index + 1) % CAPACITY;
      }
      births.needsUpdate = true;
      splashes.instanceMatrix.needsUpdate = true;
    },
  };
}
