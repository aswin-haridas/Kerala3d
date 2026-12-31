import * as THREE from 'three';
import { DETAIL } from '../offroad/ground.js';
import { NOISE, roadWetness } from '../zones/materials.js';
import { nodes } from '../render/nodes.js';

export const PART = { hillRoad: -1, road: 0, wall: 1, window: 2, roof: 3 };

/** Draws windows, weathered plaster and road grain in the shader, so buildings need no extra triangles. */
export function townMaterial() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (nodes) return nodes.townMaterial(material, DETAIL, roadWetness);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailCentre = DETAIL.centre;
    shader.uniforms.uRoadWetness = roadWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 part;\nuniform vec2 uDetailCentre;\nvarying vec2 vPart;\nvarying vec3 vSpot;\nvarying vec2 vAlong;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPart = part;
        vSpot = position;
        // Coarse hills would swallow far roads in places, so those are painted on the hills instead.
        if (part.x < -0.5 && !(distance(position.xz + modelMatrix[3].xz, uDetailCentre) < ${DETAIL.radius.toFixed(1)})) transformed.y -= 60.0;
        vAlong = normalize(vec2(-normal.z, normal.x) + 1e-5);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPart;
        varying vec3 vSpot;
        varying vec2 vAlong;
        uniform float uRoadWetness;
        ${NOISE}
        float townHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = dot(vSpot.xz, vAlong);
        float blotch = worldNoise(vSpot.xz * 0.35 + vSpot.y * 0.5);
        float gloss = 0.0;
        if (vPart.x < 0.5) {
          float close = 1.0 - smoothstep(25.0, 90.0, length(vViewPosition));
          float grain = worldNoise(vSpot.xz * 9.0) * 0.6 + worldNoise(vSpot.xz * 23.0) * 0.4 - 0.5;
          diffuseColor.rgb *= 1.1 + blotch * 0.35 + grain * 0.5 * close;
          if (uRoadWetness > 0.0) {
            float puddle = smoothstep(0.5, 0.66, worldNoise(vSpot.xz * 0.24 + 31.0) * 0.72 + worldNoise(vSpot.xz * 1.4) * 0.28);
            gloss = mix(0.5, 0.97, puddle) * uRoadWetness;
            diffuseColor.rgb *= 1.0 - gloss * 0.62;
          }
        } else if (vPart.x > 2.5) {
          diffuseColor.rgb *= 0.72 + 0.4 * blotch;
        } else {
          float streak = worldNoise(vec2(along * 1.7, vSpot.y * 0.16));
          vec3 plaster = diffuseColor.rgb * (0.84 + 0.2 * blotch) * (1.0 - 0.24 * smoothstep(0.55, 0.9, streak));
          if (vPart.x < 1.5) {
            float damp = 1.0 - smoothstep(0.0, 1.1, vPart.y + (blotch - 0.5) * 0.7);
            plaster = mix(plaster, plaster * vec3(0.5, 0.55, 0.42), damp * 0.8);
            float ledge = abs(fract(vPart.y / 3.2 + 0.5) - 0.5) * 3.2;
            plaster *= 1.0 - 0.22 * (1.0 - smoothstep(0.05, 0.1 + fwidth(vPart.y), ledge)) * step(1.6, vPart.y);
            diffuseColor.rgb = plaster;
          } else {
            float bay = along / 2.5;
            float at = fract(bay) * 2.5;
            float id = townHash(vec2(floor(bay), floor(vSpot.y / 3.2)));
            float soft = fwidth(along) + 0.01;
            float opening = smoothstep(0.5 - soft, 0.5 + soft, at) * (1.0 - smoothstep(2.0 - soft, 2.0 + soft, at));
            float pane = max(max(step(at, 0.58), step(1.92, at)), max(step(vPart.y, 0.07), step(0.93, vPart.y)));
            float bar = fract((at - 0.58) / 0.447);
            pane = max(pane, step(min(bar, 1.0 - bar) * 0.447, 0.03));
            vec3 glass = mix(vec3(0.035, 0.05, 0.06), vec3(0.16, 0.21, 0.24), vPart.y * (0.4 + 0.6 * id));
            glass = mix(glass, vec3(0.42, 0.37, 0.29), step(0.72, id) * 0.6);
            vec3 frame = id > 0.4 ? vec3(0.23, 0.13, 0.07) : vec3(0.55, 0.55, 0.5);
            vec3 inside = mix(glass, frame, pane) * (1.0 - 0.5 * smoothstep(0.62, 1.0, vPart.y));
            diffuseColor.rgb = mix(plaster, inside, mix(opening, 0.6, smoothstep(0.5, 1.6, soft)));
          }
        }`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - gloss;'); // the last pass mirrors the scene in wet roads
  };
  material.customProgramCacheKey = () => 'kerala-town';
  return material;
}
