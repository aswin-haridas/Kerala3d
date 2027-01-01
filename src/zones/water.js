import * as THREE from 'three';
import { nodes } from '../render/nodes.js';
import { NOISE } from './materials.js';

const SURF = `
  vec2 swash = mod(vWaterWorld.xz, 1024.0);
  float ragged = worldNoise(swash * 0.09) * 0.8 + worldNoise(swash * 0.6) * 0.35;
  float roller = fract(vDepth * 0.45 + ragged * 0.6 + uTime * 0.09);
  float crest = smoothstep(0.72, 0.97, roller) * (1.0 - smoothstep(0.97, 1.0, roller)) * (1.0 - smoothstep(0.9, 2.6, vDepth));
  float lace = 1.0 - smoothstep(0.05, 0.22, vDepth + (ragged - 0.6) * 0.18);
  float foam = clamp(max(crest, lace) * (0.45 + 0.75 * worldNoise(swash * 2.3 + uTime * 0.15)), 0.0, 1.0);
  diffuseColor.rgb = mix(vec3(0.1, 0.3, 0.29), vec3(0.018, 0.1, 0.14), smoothstep(0.3, 6.0, vDepth)) * (0.85 + ripple * 0.15);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), foam);
  diffuseColor.a = max(foam, smoothstep(0.0, 1.6, vDepth) * 0.55 + smoothstep(1.0, 5.0, vDepth) * 0.45);`;

// Ripples tilt the surface, which breaks the sun's glint into sparkles. Far ones are too small to see, so they blur it instead.
const RIPPLE_TILT = `
  vec2 rippleTilt(vec2 at, float away) {
    vec2 tilt = vec2(0.0);
    vec2 along = vec2(0.8, 0.6);
    float across = 0.55;
    float speed = 0.9;
    vec2 bent = at + 1.3 * sin(at.yx * 0.19 + uTime * 0.21);
    for (int i = 0; i < 5; i++) {
      tilt += along * cos(dot(along, bent) * across + uTime * speed) * 0.034 * (1.0 - smoothstep(30.0, 90.0, away * across));
      along = mat2(-0.7374, 0.6755, -0.6755, -0.7374) * along;
      across *= 1.83;
      speed *= 1.35;
    }
    return tilt;
  }
`;
const BRIGHTEST_GLINT = 5;

/** Rippling water. With shore, a depth in metres at each corner clears the shallows and rolls foam in over them. */
export function createWaterMaterial(uTime, { shore = false } = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: 0x265458,
    roughness: 0.14,
    metalness: 0.3,
    envMapIntensity: 1.2,
    side: THREE.DoubleSide,
    transparent: shore,
  });
  if (nodes) return nodes.waterMaterial(material, { time: uTime, shore });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWaterWorld;\n${shore ? 'attribute float depth;\nvarying float vDepth;' : ''}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n${shore ? 'vDepth = depth;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vWaterWorld;\n${RIPPLE_TILT}\n${shore ? `varying float vDepth;\n${NOISE}` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Waves of many lengths and ways, bent by each other, so that no stripes show from above.
        vec2 at = vWaterWorld.xz;
        float swell = sin(at.x * 0.085 + at.y * 0.04 + uTime * 0.6 + 2.0 * sin(at.y * 0.021)) + sin(at.y * 0.11 - at.x * 0.055 + uTime * 0.5 + 2.0 * sin(at.x * 0.017));
        float chop = sin(at.x * 0.37 + at.y * 0.21 + uTime * 1.3 + 1.7 * sin(at.y * 0.13)) + sin(at.y * 0.53 - at.x * 0.29 + uTime * 1.6 + 1.7 * sin(at.x * 0.11));
        float ripple = swell * 0.16 + chop * 0.2;
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.88, vec3(0.22, 0.44, 0.46), ripple * 0.5 + 0.5);
        ${shore ? SURF : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float waterAway = length(vViewPosition);
        roughnessFactor = mix(roughnessFactor, 0.3, smoothstep(20.0, 300.0, waterAway));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 tilt = rippleTilt(mod(vWaterWorld.xz, 4096.0), waterAway);
        normal = normalize(normal - (viewMatrix * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float glint = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
        reflectedLight.directSpecular *= min(1.0, ${BRIGHTEST_GLINT.toFixed(1)} / max(glint, 1e-4));`);
  };
  material.customProgramCacheKey = () => `periyar-water:${shore}`;
  return material;
}
