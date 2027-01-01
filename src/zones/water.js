import * as THREE from 'three';
import { KEEP_SHARE_BELOW } from '../render/sunShare.js';
import { nodes } from '../render/nodes.js';
import { SKY_EXPOSURE, WITHOUT_GLARE } from './atmosphere.js';
import { NOISE } from './materials.js';

const WAVE_PIXELS = 256;
const STEEPEST = 4; // times the usual slope, the most the wave picture can hold
const BRIGHTEST_GLINT = 2.2;

/** A tile of waves. Red and green hold the slope, and blue the slope squared, so that smaller copies still know how rough the water was. */
export function bakeWaves(pixels = WAVE_PIXELS) {
  const sine = Float32Array.from({ length: pixels }, (_, i) => Math.sin((i / pixels) * Math.PI * 2));
  const slopes = [new Float32Array(pixels * pixels), new Float32Array(pixels * pixels)];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let wave = 0; wave < 56; wave++) {
    const length = 3 * 1.055 ** wave; // how many fit in the tile
    const turn = (random() + random() + random() - 1.5) * 1.9; // mostly down the wind
    const [across, down] = [Math.round(Math.cos(turn) * length), Math.round(Math.sin(turn) * length)];
    const size = Math.hypot(across, down);
    const start = Math.floor(random() * pixels);
    for (let j = 0; j < pixels; j++) {
      for (let i = 0; i < pixels; i++) {
        const steep = sine[(((across * i + down * j + start) % pixels) + pixels) % pixels];
        slopes[0][j * pixels + i] += (steep * across) / size;
        slopes[1][j * pixels + i] += (steep * down) / size;
      }
    }
  }
  const usual = Math.sqrt(slopes[0].reduce((sum, value, i) => sum + value ** 2 + slopes[1][i] ** 2, 0) / (2 * pixels * pixels));
  const data = new Uint8Array(pixels * pixels * 4);
  for (let i = 0; i < pixels * pixels; i++) {
    const [x, z] = slopes.map((list) => THREE.MathUtils.clamp(list[i] / usual / STEEPEST, -1, 1));
    data.set([(x * 0.5 + 0.5) * 255, (z * 0.5 + 0.5) * 255, ((x * x + z * z) / 2) * 255, 255].map(Math.round), i * 4);
  }
  return data;
}

let waves;
function waveTexture() {
  if (waves) return waves;
  waves = new THREE.DataTexture(bakeWaves(), WAVE_PIXELS, WAVE_PIXELS);
  waves.wrapS = waves.wrapT = THREE.RepeatWrapping;
  waves.minFilter = THREE.LinearMipmapLinearFilter;
  waves.magFilter = THREE.LinearFilter;
  waves.generateMipmaps = true;
  waves.anisotropy = 4;
  waves.needsUpdate = true;
  return waves;
}

const WAVES = `
  uniform sampler2D uWaves;
  void addWaves(vec2 at, float turn, float metres, float speed, float steep, inout vec2 slope, inout float hidden) {
    vec2 axis = vec2(cos(turn), sin(turn));
    vec2 uv = vec2(dot(at, axis), dot(at, vec2(-axis.y, axis.x))) / metres - vec2(uTime * speed / metres, 0.0);
    vec3 wave = texture2D(uWaves, uv).rgb;
    vec2 tilt = (wave.rg * 2.0 - 1.0) * ${STEEPEST.toFixed(1)};
    hidden += max(wave.b * ${(STEEPEST ** 2).toFixed(1)} - dot(tilt, tilt) * 0.5, 0.0) * steep * steep; // waves too small to see
    slope += (axis * tilt.x + vec2(-axis.y, axis.x) * tilt.y) * steep;
  }
`;

const RIVER_COLOUR = `
  float foam = 0.0;
  diffuseColor.rgb = mix(vec3(0.03, 0.062, 0.042), vec3(0.055, 0.07, 0.036), gust);`;

const BANK_COLOUR = `
  float bank = texture2D(uBanks, (vWaterWorld.xz - uBankBox.xy) / uBankBox.zw).r + (slope.x + slope.y) * 0.12;
  diffuseColor.rgb = mix(vec3(0.13, 0.105, 0.055), diffuseColor.rgb, smoothstep(0.52, 0.92, bank));
  diffuseColor.a = smoothstep(0.46, 0.6, bank);`;

const SURF = `
  vec2 swash = mod(vWaterWorld.xz, 1024.0);
  float ragged = worldNoise(swash * 0.09) * 0.8 + worldNoise(swash * 0.6) * 0.35;
  float roller = fract(vDepth * 0.45 + ragged * 0.6 + uTime * 0.09);
  float crest = smoothstep(0.72, 0.97, roller) * (1.0 - smoothstep(0.97, 1.0, roller)) * (1.0 - smoothstep(0.9, 2.6, vDepth));
  float lace = 1.0 - smoothstep(0.05, 0.22, vDepth + (ragged - 0.6) * 0.18);
  float foam = clamp(max(crest, lace) * (0.45 + 0.75 * worldNoise(swash * 2.3 + uTime * 0.15)), 0.0, 1.0);
  diffuseColor.rgb = mix(vec3(0.1, 0.3, 0.29), vec3(0.018, 0.1, 0.14), smoothstep(0.3, 6.0, vDepth));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), foam);
  diffuseColor.a = max(foam, smoothstep(0.0, 1.6, vDepth) * 0.55 + smoothstep(1.0, 5.0, vDepth) * 0.45);`;

// What the river mirrors, drawn by createRiverMirror. Waves shift it, and waves too small to see smear it downwards.
const MIRROR = `
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform vec2 uMirrorOn; // how much it shows, and the height it was drawn for
  vec4 mirrorAt(vec2 slope, float blur) {
    vec4 spot = uMirrorMatrix * vec4(vWaterWorld.x, -vWaterWorld.z, 0.0, 1.0);
    vec2 uv = spot.xy / max(spot.w, 1e-4);
    vec2 inside = smoothstep(vec2(-0.2), vec2(-0.1), uv) * smoothstep(vec2(-0.2), vec2(-0.1), 1.0 - uv); // the picture can be a frame old
    float shown = uMirrorOn.x * inside.x * inside.y * step(0.0, spot.w) * (1.0 - smoothstep(1.5, 4.0, abs(vWaterWorld.y - uMirrorOn.y)));
    if (shown < 0.004) return vec4(0.0);
    vec2 tilt = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xz * vec2(0.45, 0.6);
    uv += tilt;
    vec3 seen = texture2D(uMirror, clamp(uv, 0.002, 0.998)).rgb * 0.4;
    seen += texture2D(uMirror, clamp(uv + vec2(0.0, blur), 0.002, 0.998)).rgb * 0.3;
    seen += texture2D(uMirror, clamp(uv - vec2(0.0, blur), 0.002, 0.998)).rgb * 0.3;
    return vec4(max(seen, 0.0), shown);
  }
`;

const lightWater = (mirror) => `#include <lights_fragment_end>
  float facing = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
  float spread = sqrt(hidden * 2.0);
  float shine = (0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.69 * spread)) / (1.0 + 22.7 * pow(spread, 1.5))) * (1.0 - foam);
  vec3 bounce = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  bounce = normalize(vec3(bounce.x, abs(bounce.y) + 0.16, bounce.z)); // never into the water, and above the painted trees
  vec4 river = ${mirror ? 'mirrorAt(slope, spread * 0.22)' : 'vec4(0.0)'};
  vec3 mirrored = vec3(0.5);
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_PMREM)
    if (river.a < 0.99) mirrored = withoutGlare(min(textureLod(envMap, envMapRotation * bounce, roughnessToMip(max(roughnessFactor, 0.08))).rgb, vec3(100.0)), uSkyExposure);
  #elif defined(USE_FOG)
    mirrored = fogColor;
  #endif
  mirrored = mix(mirrored, river.rgb, river.a);
  reflectedLight.indirectSpecular = mirrored * shine;
  reflectedLight.indirectDiffuse *= 1.0 - shine;
  reflectedLight.directDiffuse *= 1.0 - shine;
  float glint = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
  reflectedLight.directSpecular *= (1.0 - foam) * min(1.0, ${BRIGHTEST_GLINT.toFixed(1)} / max(glint, 1e-4));`;

/**
 * Water with waves, a mirrored sky and sunlight glinting off it.
 * shore: a depth in metres at each corner clears the shallows and rolls foam in over them.
 * banks: { texture, box } from bakeBanks makes it shallow and muddy at the edges. mirror: uniforms from createRiverMirror.
 */
export function createWaterMaterial(uTime, { shore = false, banks = null, mirror = null } = {}) {
  const material = new THREE.MeshStandardMaterial({ color: 0x265458, roughness: 0.14, metalness: 0.3, side: THREE.DoubleSide, transparent: shore });
  if (nodes) return nodes.waterMaterial(material, { time: uTime, shore });
  material.metalness = 0;
  material.forceSinglePass = true; // or see-through water is drawn twice, back and front
  if (banks) Object.assign(material, { transparent: true, ...KEEP_SHARE_BELOW });
  const uniforms = {
    uTime, uSkyExposure: SKY_EXPOSURE, uWaves: { value: waveTexture() }, ...mirror, ...(banks && { uBanks: { value: banks.texture }, uBankBox: { value: banks.box } }),
  };
  const strength = shore ? 1.5 : 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWaterWorld;\n${shore ? 'attribute float depth;\nvarying float vDepth;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n${shore ? 'vDepth = depth;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vWaterWorld;\n${WAVES}\nuniform float uSkyExposure;\n${WITHOUT_GLARE}
        ${banks ? 'uniform sampler2D uBanks;\nuniform vec4 uBankBox;' : ''}\n${shore ? `varying float vDepth;\n${NOISE}` : ''}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${mirror ? MIRROR : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 at = mod(vWaterWorld.xz, 8192.0);
        float gust = smoothstep(0.3, 0.7, texture2D(uWaves, at / 610.0 + uTime * 0.0012).r); // wind ruffles some patches and leaves others calm
        float ruffled = mix(0.35, 0.95, gust) * ${strength.toFixed(2)};
        vec2 slope = vec2(0.0);
        float hidden = 0.0004;
        addWaves(at, 0.4, 31.0, 1.1, 0.03 * ruffled, slope, hidden);
        addWaves(at, 1.3, 9.7, 0.62, 0.04 * ruffled, slope, hidden);
        addWaves(at, -0.5, 2.9, 0.34, 0.045 * ruffled, slope, hidden);
        ${shore ? SURF : RIVER_COLOUR}
        ${banks ? BANK_COLOUR : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(pow(hidden * 2.0, 0.25), 0.9, foam);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal - (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', lightWater(mirror));
  };
  material.customProgramCacheKey = () => `water:${shore}:${Boolean(banks)}:${Boolean(mirror)}`;
  return material;
}
