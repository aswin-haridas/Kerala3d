import * as THREE from 'three';
import { NOISE, photoColor, PHOTO_MEANS, RELIEF_NORMAL } from './materials.js';
import { nodes } from '../render/nodes.js';

const vec3 = (values) => `vec3(${values.map((value) => value.toFixed(3)).join(', ')})`;

/** Satellite colour is dark and blurred, so pull it towards living grass or dry earth. Ground and grass share this. */
export const WILD_COVER = `
  vec3 wildCover(vec3 photo) {
    float green = smoothstep(0.95, 1.2, photo.g / max(photo.r, 0.001));
    vec3 tint = mix(vec3(0.20, 0.155, 0.08), vec3(0.085, 0.13, 0.036), green);
    float light = clamp(dot(photo, vec3(0.3, 0.6, 0.1)) * 14.0, 0.6, 1.6);
    return mix(photo * 1.5, tint * light, 0.62);
  }
`;

const ROCK = `
  // Layered, cracked rock. "out" values: colour, and height in metres for the light to catch.
  vec3 rockAt(vec3 spot, out float height) {
    float warp = worldNoise(spot.xz * 0.25) * 3.0;
    float strata = worldNoise(vec2(spot.y * 2.5 + warp, (spot.x + spot.z) * 0.25));
    vec2 face = vec2(spot.x + spot.y, spot.z - spot.y);
    float lumps = worldNoise(face) * 0.6 + worldNoise(face * 4.0) * 0.4;
    float close = 1.0 - smoothstep(12.0, 45.0, length(vViewPosition));
    float grit = (worldNoise(face * 13.0) * 0.6 + worldNoise(face * 41.0) * 0.4 - 0.5) * close;
    float crack = smoothstep(0.035, 0.0, abs(worldNoise(face * 0.75 + lumps * 0.8 + grit * 0.15) - 0.5)) * smoothstep(0.35, 0.65, warp / 3.0);
    height = strata * 0.22 + lumps * 0.2 + grit * 0.05 - crack * 0.1;
    vec3 stone = mix(vec3(0.085, 0.08, 0.07), vec3(0.29, 0.265, 0.225), clamp(strata * 0.5 + lumps * 0.5 + grit * 0.7, 0.0, 1.0));
    stone = mix(stone, vec3(0.075, 0.095, 0.035), smoothstep(0.55, 0.8, worldNoise(face * 0.5 + 9.0)) * 0.5);
    return stone * (1.0 - crack * 0.55);
  }
`;

const GROUND_COLOUR = `
  float away = length(vViewPosition);
  vec3 spot = vWildSpot;
  float fade2 = 1.0 - smoothstep(90.0, 280.0, away);
  float fade9 = 1.0 - smoothstep(25.0, 80.0, away);
  float fade31 = 1.0 - smoothstep(7.0, 26.0, away);
  float turf = 0.5 + (worldNoise(spot.xz * 2.0) - 0.5) * 0.5 * fade2 + (worldNoise(spot.xz * 9.0) - 0.5) * 0.45 * fade9 + (worldNoise(spot.xz * 31.0) - 0.5) * 0.5 * fade31;
  float patches = worldNoise(vWildXZ * 0.06) * 0.45 + worldNoise(spot.xz * 0.25) * 0.55;
  vec3 cover = wildCover(WILD_PHOTO);
  float lush = smoothstep(0.95, 1.25, cover.g / max(cover.r, 0.001));
  vec3 surface = cover * (0.5 + turf) * mix(vec3(0.78, 0.94, 0.8), vec3(1.28, 1.12, 0.82), patches);
  vec3 earth = texture2D(uEarth, spot.xz * 0.25).rgb / ${vec3(PHOTO_MEANS.laterite)};
  float bare = smoothstep(0.56, 0.78, worldNoise(spot.xz * 0.5) * 0.55 + patches * 0.45) * mix(0.85, 0.45, lush);
  surface = mix(surface, earth * vec3(0.16, 0.10, 0.055) * (0.6 + turf * 0.8), bare);

  float stoneHeight;
  vec3 stone = rockAt(spot, stoneHeight);
  float rock = smoothstep(0.0, 0.1, 0.79 - vWildUp + (patches - 0.5) * 0.24 + (turf - 0.5) * 0.05);
  surface = mix(surface, stone, rock);

  float shine = 0.0;
  float worn = 0.0;
  #ifdef WILD_ZONES
    vec4 zones = vZone;
    float beach = smoothstep(0.3, 0.7, zones.w + (patches - 0.5) * 0.35);
    float wet = 1.0 - smoothstep(-0.1, 0.55, spot.y + (patches - 0.5) * 0.25);
    surface = mix(surface, mix(vec3(0.36, 0.275, 0.17), vec3(0.13, 0.098, 0.062), wet) * (0.72 + turf * 0.56), beach);
    #ifdef DISTANT_HILLS
      vec2 roadUv = (vWildXZ - uRoadBox.xy) / uRoadBox.z;
      if (all(greaterThan(roadUv, vec2(0.0))) && all(lessThan(roadUv, vec2(1.0)))) zones.xy = texture2D(uRoads, roadUv).rg;
    #endif
    float ragged = (turf - 0.5) * 0.7;
    float track = smoothstep(0.25, 0.7, zones.y + ragged * zones.y);
    surface = mix(surface, earth * vec3(0.27, 0.135, 0.062) * (0.55 + turf * 0.9), track);
    float mud = smoothstep(0.15, 0.65, zones.z + ragged * zones.z);
    surface = mix(surface, earth * vec3(0.05, 0.027, 0.014), mud);
    vec3 tar = texture2D(uTar, spot.xz * 0.25).rgb / ${vec3(PHOTO_MEANS.asphalt)};
    surface = mix(surface, tar * vec3(0.075, 0.077, 0.08) * (0.8 + turf * 0.4), zones.x);
    worn = max(max(zones.x, beach * 0.6), max(track, mud));
    shine = max(mud, beach * wet * 0.9);
  #endif
  diffuseColor.rgb = surface;`;

const GROUND_RELIEF = `
  float relief = mix(turf * 0.09, stoneHeight, rock) * (1.0 - worn * 0.7);
  normal = reliefNormal(normal, -vViewPosition, relief * (1.0 - smoothstep(18.0, 110.0, away)));`;

/**
 * Turns a material into grass, bare earth and rock. photo is GLSL for the satellite colour at this point.
 * With zones, the geometry says where there is asphalt, track and mud.
 */
export function wildSurface(material, { photo, uniforms = {}, declarations = '', vertex = '', zones = false, maps = {} }) {
  if (nodes) {
    const [earth, tar] = ['laterite', 'asphalt'].map((name) => ({ map: photoColor(name), mean: PHOTO_MEANS[name] }));
    return nodes.wildMaterial(material, { earth, tar, zones, ...maps });
  }
  const all = { uEarth: { value: photoColor('laterite') }, uTar: { value: photoColor('asphalt') }, ...uniforms };
  material.defines = { ...material.defines, ...(zones && { WILD_ZONES: '' }) };
  const shared = `varying vec3 vWildSpot;\nvarying vec2 vWildXZ;\nvarying float vWildUp;\n${zones ? 'varying vec4 vZone;' : ''}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, all);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${shared}\n${zones ? 'attribute vec4 zone;' : ''}\n${declarations}`)
      // Far from the map's centre a plain world position is too coarse for fine texture, so count from a nearby point.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 nearby = floor(cameraPosition.xz / 4096.0) * 4096.0;
        vWildXZ = position.xz + modelMatrix[3].xz;
        vWildSpot = vec3(position.x + (modelMatrix[3].x - nearby.x), position.y + modelMatrix[3].y, position.z + (modelMatrix[3].z - nearby.y));
        vWildUp = normal.y;
        ${zones ? 'vZone = zone;' : ''}
        ${vertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${shared}\nuniform sampler2D uEarth;\nuniform sampler2D uTar;\n${declarations}\n${NOISE}\n${RELIEF_NORMAL}\n${WILD_COVER}\n${ROCK}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND_COLOUR.replace('WILD_PHOTO', photo)}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GROUND_RELIEF}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.96, 0.35, shine);');
  };
  material.customProgramCacheKey = () => `wild:${photo}:${vertex}`;
  return material;
}

/** Boulders, using the same rock as the hillsides. */
export function boulderMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  if (nodes) return nodes.boulderMaterial(material);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockSpot = mat3(instanceMatrix) * position + mod(instanceMatrix[3].xyz, 64.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRockSpot;\n${NOISE}\n${RELIEF_NORMAL}\n${ROCK}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat rockHeight;\ndiffuseColor.rgb = rockAt(vRockSpot * 1.5, rockHeight);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = reliefNormal(normal, -vViewPosition, rockHeight * 0.5 * (1.0 - smoothstep(15.0, 70.0, length(vViewPosition))));');
  };
  material.customProgramCacheKey = () => 'wild-boulder';
  return material;
}
