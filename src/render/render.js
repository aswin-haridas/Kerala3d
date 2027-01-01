import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { nodes } from './nodes.js';
import { keepSunShare } from './sunShare.js';

const EDGE_SAMPLES = 0;

const FULLSCREEN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VIEW_FROM_DEPTH = `
  uniform sampler2D tDepth;
  uniform vec2 uDepthParams;
  uniform vec2 uProjectionScale;
  uniform vec2 uDepthSize;
  uniform vec2 uInvDepthSize;
  vec3 viewAt(vec2 uv) {
    vec2 pixel = clamp(floor(uv * uDepthSize), vec2(0.0), uDepthSize - 1.0);
    float depth = texelFetch(tDepth, ivec2(pixel), 0).r;
    vec2 ndc = (pixel + 0.5) * uInvDepthSize * 2.0 - 1.0;
    float z = -uDepthParams.x / (depth * 2.0 - 1.0 + uDepthParams.y);
    return vec3(ndc / uProjectionScale * -z, z);
  }
  vec3 nearestStep(vec2 here, vec3 spot, vec2 stride) {
    vec3 ahead = viewAt(here + stride) - spot;
    vec3 behind = spot - viewAt(here - stride);
    return abs(ahead.z) < abs(behind.z) ? ahead : behind;
  }
`;

// Visibility bitmask (Therrien et al. 2023): each slice marks which of 32 sectors of the sky are blocked. Things have a
// thickness, so light still passes behind a pole or a railing.
const OCCLUSION_FRAGMENT = `
  varying vec2 vUv;
  ${VIEW_FROM_DEPTH}
  const int SLICES = 2;
  const int STEPS = 3;
  const float RADIUS = 0.5;
  const float THICKNESS = 0.9; // of the radius
  const float DARKEST = 0.15;
  const float GROUNDING = 1.9; // above 1 makes up for everything past the radius, which is never searched
  const float HALF_PI = 1.5707963;
  uint sectorsBetween(float from, float to) {
    uint first = uint(clamp(from, 0.0, 1.0) * 31.0 + 0.5);
    uint last = uint(clamp(to, 0.0, 1.0) * 31.0 + 0.5);
    return last <= first ? 0u : (0xFFFFFFFFu >> (32u - (last - first))) << first;
  }
  float countSectors(uint sectors) {
    sectors -= (sectors >> 1) & 0x55555555u;
    sectors = (sectors & 0x33333333u) + ((sectors >> 2) & 0x33333333u);
    return float((((sectors + (sectors >> 4)) & 0x0F0F0F0Fu) * 0x01010101u) >> 24);
  }
  float angleFrom(vec3 toViewer, vec3 offset) { return acos(clamp(dot(normalize(offset), toViewer), -1.0, 1.0)); }
  void main() {
    vec2 here = vUv + 0.5 * uInvDepthSize; // the middle of a depth pixel, not the line between two
    vec3 spot = viewAt(here);
    float distance = -spot.z;
    if (distance > 140.0) { gl_FragColor = vec4(1.0); return; }
    vec2 pixel = 2.0 * uInvDepthSize;
    vec3 normal = normalize(cross(nearestStep(here, spot, vec2(pixel.x, 0.0)), nearestStep(here, spot, vec2(0.0, pixel.y))));
    spot += normal * (0.006 + distance * 0.003);
    vec3 toViewer = normalize(-spot);
    float reach = max(RADIUS, distance * 0.02);
    vec2 span = min(uProjectionScale * reach * 0.5 / distance, vec2(0.16));
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.yx + 37.0, vec2(0.06711056, 0.00583715))));
    float visible = 0.0;
    for (int slice = 0; slice < SLICES; slice++) {
      float turn = (float(slice) + noise) * 3.1415927 / float(SLICES);
      vec2 along = vec2(cos(turn), sin(turn));
      vec3 across = normalize(cross(vec3(along, 0.0), toViewer));
      vec3 inSlice = normal - across * dot(normal, across);
      float tilt = sign(dot(inSlice, vec3(along, 0.0) - toViewer * dot(vec3(along, 0.0), toViewer))) * angleFrom(toViewer, inSlice + toViewer * 1e-5);
      uint blocked = 0u;
      for (int side = -1; side <= 1; side += 2) {
        for (int i = 0; i < STEPS; i++) {
          float share = (float(i) + jitter) / float(STEPS);
          vec2 at = here + along * float(side) * (share * share * span + uInvDepthSize * 2.0);
          if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) continue;
          vec3 front = viewAt(at) - spot;
          if (dot(front, front) > reach * reach) continue;
          vec3 back = front - toViewer * reach * THICKNESS;
          vec2 angles = float(side) * vec2(angleFrom(toViewer, front), angleFrom(toViewer, back)) - tilt;
          vec2 edges = sin(clamp(angles, -HALF_PI, HALF_PI)) * 0.5 + 0.5; // light from straight above counts most
          blocked |= sectorsBetween(min(edges.x, edges.y), max(edges.x, edges.y));
        }
      }
      visible += 1.0 - countSectors(blocked) / 32.0;
    }
    float light = max(DARKEST, pow(visible / float(SLICES), GROUNDING));
    gl_FragColor = vec4(vec3(mix(light, 1.0, smoothstep(75.0, 140.0, distance))), 1.0);
  }
`;

const VIEW_Z = `
  uniform sampler2D tDepth;
  uniform vec2 uDepthParams;
  uniform vec2 uDepthSize;
  float viewZAt(vec2 uv) {
    vec2 pixel = clamp(floor(uv * uDepthSize), vec2(0.0), uDepthSize - 1.0);
    float depth = texelFetch(tDepth, ivec2(pixel), 0).r;
    return -uDepthParams.x / (depth * 2.0 - 1.0 + uDepthParams.y);
  }
`;

const WET_REFLECTION = `
  const int MARCH_STEPS = 22;
  const int REFINE_STEPS = 4;
  vec2 screenAt(vec3 spot) { return spot.xy * uProjectionScale / -spot.z * 0.5 + 0.5; }
  vec3 wetReflection(vec3 color, float gloss, float viewZ) {
    vec3 origin = vec3((vUv * 2.0 - 1.0) / uProjectionScale * -viewZ, viewZ);
    vec3 incoming = normalize(origin);
    vec3 ray = reflect(incoming, uViewUp);
    float reach = 0.25;
    float before = 0.0;
    bool hit = false;
    for (int i = 0; i < MARCH_STEPS; i++) {
      vec3 spot = origin + ray * reach;
      vec2 uv = screenAt(spot);
      if (spot.z > -0.1 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
      float behind = viewZAt(uv) - spot.z;
      if (behind > 0.02 && behind < (reach - before) * 1.5 + 0.3) { hit = true; break; }
      before = reach;
      reach *= 1.32;
    }
    float fresnel = 0.09 + 0.91 * pow(1.0 - clamp(dot(-incoming, uViewUp), 0.0, 1.0), 5.0);
    vec2 skyAt = screenAt(ray);
    bool skySeen = ray.z < -0.01 && all(greaterThan(skyAt, vec2(0.0))) && all(lessThan(skyAt, vec2(1.0))) && viewZAt(skyAt) < -900.0;
    vec3 sky = skySeen ? min(texture2D(tScene, skyAt).rgb, vec3(4.0)) : uHazeColor;
    color = mix(color, sky, fresnel * gloss * 0.7);
    if (!hit) return color;
    for (int i = 0; i < REFINE_STEPS; i++) {
      float middle = (before + reach) * 0.5;
      vec3 spot = origin + ray * middle;
      if (viewZAt(screenAt(spot)) > spot.z) reach = middle; else before = middle;
    }
    vec2 found = screenAt(origin + ray * reach);
    float smear = (1.0 - gloss) * 0.05 * reach / (reach - viewZ);
    vec3 mirrored = vec3(0.0);
    for (int i = -2; i <= 2; i++) {
      vec2 tap = found + vec2(0.0, float(i) * smear * 0.5);
      mirrored += min(texture2D(tScene, clamp(tap, 0.001, 0.999)).rgb, vec3(4.0));
    }
    vec2 border = smoothstep(vec2(0.0), vec2(0.08), found) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - found);
    return mix(color, mirrored / 5.0, fresnel * gloss * border.x * border.y);
  }
`;

const COMPOSITE_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tOcclusion;
  uniform vec2 uOcclusionTexel;
  uniform vec2 uSunScreen;
  uniform float uAspect;
  uniform vec3 uSunColor;
  uniform float uSunStrength;
  uniform float uVolumetric;
  uniform vec3 uHazeColor;
  uniform float uHazeStrength;
  uniform float uContrast;
  uniform float uBrightest;
  uniform float uStrength;
  uniform vec3 uBalance;
  uniform float uWetness;
  uniform vec2 uProjectionScale;
  uniform vec3 uViewUp;
  ${VIEW_Z}
  ${WET_REFLECTION}
  float softOcclusion(float here) {
    float invScale = 8.0 / max(1.0 - here * 0.08, 0.001);
    float total = 0.0;
    float weights = 0.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) { // the noise evens out over any 3 by 3 block
        vec2 at = vUv + vec2(x, y) * uOcclusionTexel;
        float weight = exp(-abs(viewZAt(at) - here) * invScale);
        total += texture2D(tOcclusion, at).r * weight;
        weights += weight;
      }
    }
    return total / weights;
  }
  void main() {
    vec4 rendered = texture2D(tScene, vUv);
    vec3 color = max(rendered.rgb, vec3(0.0));
    if (uStrength > 0.001) {
      float here = viewZAt(vUv);
      float hereDist = max(0.0, -here);
      float gloss = clamp(1.0 - rendered.a, 0.0, 1.0) * uWetness * uStrength;
      if (gloss > 0.02) color = wetReflection(color, gloss, here);
      float skyShare = 2.0 - clamp(rendered.a, 1.0, 2.0);
      color *= mix(1.0, softOcclusion(here), uStrength * skyShare);

      // Gentle dual-lobe Mie sun halo (soft glow through humid tropical air)
      float sunDistance = length((vUv - uSunScreen) * vec2(uAspect, 1.0));
      float halo = exp(-sunDistance * 3.8) * 0.22 + exp(-sunDistance * 16.0) * 0.14;
      color += uSunColor * halo * uSunStrength * uStrength;

      // 360-degree humid Kerala aerial perspective & horizon scattering
      float horizon = exp(-abs(vUv.y - 0.5) * 4.8);
      if (uHazeStrength > 0.002) {
        float distHaze = smoothstep(70.0, 560.0, hereDist);
        float skyBand = smoothstep(1400.0, 2600.0, hereDist) * horizon * 0.12;
        float scatter = (distHaze * (0.14 + 0.86 * horizon) + skyBand) * uHazeStrength * uStrength;
        float sunWarm = exp(-sunDistance * 1.9) * 0.34;
        vec3 hazeTint = mix(uHazeColor, uSunColor, clamp(sunWarm, 0.0, 0.38));
        color += hazeTint * scatter;
      }

      // Refined 8-tap volumetric light shafts when facing the sun
      if (uVolumetric > 0.005) {
        vec2 toSun = uSunScreen - vUv;
        float toSunLen = max(length(toSun), 1e-4);
        float marchDist = min(toSunLen * 0.74, 0.65);
        vec2 marchStep = (toSun / toSunLen) * (marchDist / 8.0);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec2 sampleUv = vUv + marchStep * jitter;
        float shafts = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 8; i++) {
          float inBounds = step(0.0, sampleUv.x) * step(sampleUv.x, 1.0) * step(0.0, sampleUv.y) * step(sampleUv.y, 1.0);
          vec2 suv = clamp(sampleUv, vec2(0.001), vec2(0.999));
          float sDist = max(0.0, -viewZAt(suv));
          shafts += smoothstep(160.0, 920.0, sDist) * decay * inBounds;
          decay *= 0.86;
          sampleUv += marchStep;
        }
        shafts *= (1.0 / 8.0);
        float shaftFalloff = exp(-sunDistance * 2.2) * (0.72 + 0.28 * horizon);
        color += uSunColor * shafts * shaftFalloff * 0.12 * uVolumetric * uStrength;
      }

      // Subtle time-of-day color balance & clean linear contrast pivot
      color *= mix(vec3(1.0), uBalance, uStrength);
      float lush = max(0.0, color.g - max(color.r, color.b)) * uStrength;
      color += vec3(0.16, -0.24, 0.1) * lush;
      float cAmt = mix(1.0, uContrast, uStrength);
      if (abs(cAmt - 1.0) > 0.001) {
        const float pivot = 0.18;
        color = max(pivot * pow(max(color / pivot, vec3(1e-4)), vec3(cAmt)), vec3(0.0));
      }
      vec2 edge = vUv - 0.5;
      color *= 1.0 - dot(edge, edge) * 0.26 * uStrength;
    }
    color *= min(1.0, uBrightest / max(max(color.r, max(color.g, color.b)), 1e-4)); // or a glint floods the screen with glow
    gl_FragColor = vec4(color, 1.0);
  }
`;

const DETAIL_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform float uTime;
  uniform float uMotionBlur;
  uniform float uStrength;
  float lightAt(vec2 uv) { return dot(texture2D(tDiffuse, uv).rgb, vec3(0.299, 0.587, 0.114)); }
  void main() {
    vec2 pixel = uTexelSize;
    vec3 center = texture2D(tDiffuse, vUv).rgb;
    vec3 color = clamp(center, 0.0, 1.0);
    float roadside = smoothstep(0.12, 0.38, abs(vUv.x - 0.5));
    float underfoot = 1.0 - smoothstep(0.0, 0.16, vUv.y);
    float blur = clamp(uMotionBlur, 0.0, 1.0) * (1.0 - smoothstep(0.1, 0.55, vUv.y)) * max(roadside, underfoot);
    if (blur > 0.005) {
      vec2 radial = (vUv - 0.5) * (blur * 0.034);
      vec3 acc = color;
      float wSum = 1.0;
      for (int i = 1; i <= 6; i++) {
        float fi = float(i) / 6.0;
        float w = 1.0 - fi * 0.55;
        vec2 tapUv = clamp(vUv - radial * fi, vec2(0.001), vec2(0.999));
        acc += clamp(texture2D(tDiffuse, tapUv).rgb, 0.0, 1.0) * w;
        wSum += w;
      }
      color = acc / wSum;
    }
    vec2 lens = vUv - 0.5;
    vec2 fringe = lens * dot(lens, lens) * 0.003 * uStrength;
    color.r += texture2D(tDiffuse, vUv - fringe).r - center.r;
    color.b += texture2D(tDiffuse, vUv + fringe).b - center.b;
    color = clamp(color, 0.0, 1.0);
    float light = dot(color, vec3(0.299, 0.587, 0.114));
    vec4 beside = vec4(
      lightAt(vUv + vec2(pixel.x, 0.0)), lightAt(vUv - vec2(pixel.x, 0.0)),
      lightAt(vUv + vec2(0.0, pixel.y)), lightAt(vUv - vec2(0.0, pixel.y))
    );
    float midtone = 1.0 - pow(abs(light * 2.0 - 1.0), 3.0);
    float blurAtten = 1.0 - blur * 0.65;
    float fine = clamp(light - dot(beside, vec4(0.25)), -0.06, 0.06) * blurAtten;
    float rich = light + fine * (0.45 + 0.2 * midtone);
    vec3 outColor = clamp(color * clamp(rich / max(light, 0.02), 0.78, 1.25), 0.0, 1.0);
    float outLight = dot(outColor, vec3(0.299, 0.587, 0.114));
    float invL = clamp(1.0 - outLight, 0.0, 1.0);
    float grainWeight = invL * (0.4 + 0.6 * invL) * (1.0 - smoothstep(0.55, 0.95, outLight));
    vec2 gSeed = gl_FragCoord.xy + vec2(fract(uTime * 5.71) * 113.0, fract(uTime * 9.17) * 179.0);
    float grain = fract(52.9829189 * fract(dot(gSeed, vec2(0.06711056, 0.00583715)))) - 0.5;
    outColor = clamp(outColor + grain * 0.044 * grainWeight, 0.0, 1.0);
    gl_FragColor = vec4(outColor, 1.0);
  }
`;

const screenMaterial = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false,
});

const BLOOM_THRESHOLD = 1.15;
const BRIGHTEST = 6; // as shown on screen: well past white, so only the glow around it gets smaller

export function createPipeline(renderer, scene, camera) {
  if (nodes) return nodes.createPipeline(renderer, scene, camera);
  keepSunShare();
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const half = new THREE.Vector2(1, 1);
  const quarter = new THREE.Vector2(1, 1);
  const sceneTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: EDGE_SAMPLES,
    depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.FloatType),
  });
  const occlusionTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const tDepth = { value: sceneTarget.depthTexture };
  const depthParams = { value: new THREE.Vector2() };
  const projectionScale = { value: new THREE.Vector2() };
  const depthSize = { value: new THREE.Vector2(1, 1) };
  const invDepthSize = { value: new THREE.Vector2(1, 1) };
  const occlusion = new FullScreenQuad(screenMaterial(OCCLUSION_FRAGMENT, {
    tDepth,
    uDepthParams: depthParams,
    uProjectionScale: projectionScale,
    uDepthSize: depthSize,
    uInvDepthSize: invDepthSize,
  }));
  const look = {
    uSunScreen: { value: new THREE.Vector2(0.5, 0.7) },
    uSunColor: { value: new THREE.Color(0xfff5dc) },
    uSunStrength: { value: 0 },
    uVolumetric: { value: 0 },
    uHazeColor: { value: new THREE.Color(0xb7d4e2) },
    uHazeStrength: { value: 0.06 },
    uContrast: { value: 1.0 },
    uStrength: { value: 1 },
    uBalance: { value: new THREE.Vector3(1, 1, 1) },
    uTime: { value: 0 },
    uWetness: { value: 0 },
    uMotionBlur: { value: 0 },
  };
  const composite = new ShaderPass(screenMaterial(COMPOSITE_FRAGMENT, {
    tDepth,
    uDepthParams: depthParams,
    uDepthSize: depthSize,
    uSunScreen: look.uSunScreen,
    uSunColor: look.uSunColor,
    uSunStrength: look.uSunStrength,
    uVolumetric: look.uVolumetric,
    uHazeColor: look.uHazeColor,
    uHazeStrength: look.uHazeStrength,
    uContrast: look.uContrast,
    uStrength: look.uStrength,
    uBalance: look.uBalance,
    uWetness: look.uWetness,
    uBrightest: { value: BRIGHTEST },
    uProjectionScale: projectionScale,
    uViewUp: { value: new THREE.Vector3(0, 1, 0) },
    tScene: { value: sceneTarget.texture },
    tOcclusion: { value: occlusionTarget.texture },
    uOcclusionTexel: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
  }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.0, 0.38, BLOOM_THRESHOLD);
  const output = new OutputPass();
  const fxaa = new ShaderPass(FXAAShader);
  const detail = new ShaderPass(screenMaterial(DETAIL_FRAGMENT, {
    tDiffuse: { value: null },
    uTexelSize: invDepthSize,
    uTime: look.uTime,
    uMotionBlur: look.uMotionBlur,
    uStrength: look.uStrength,
  }));
  const composer = new EffectComposer(renderer);
  [composite, bloom, output, fxaa, detail].forEach((pass) => composer.addPass(pass));

  const resize = () => {
    renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(size.x, size.y);
    depthSize.value.set(size.x, size.y);
    invDepthSize.value.set(1 / size.x, 1 / size.y);
    half.set(Math.max(1, Math.floor(size.x * 0.5)), Math.max(1, Math.floor(size.y * 0.5)));
    quarter.set(Math.max(1, Math.floor(size.x * 0.25)), Math.max(1, Math.floor(size.y * 0.25)));
    occlusionTarget.setSize(half.x, half.y);
    composite.uniforms.uOcclusionTexel.value.set(1 / half.x, 1 / half.y);
    composite.uniforms.uAspect.value = size.x / size.y;
    fxaa.uniforms.resolution.value.set(1 / size.x, 1 / size.y);
    composer.setPixelRatio(1);
    composer.setSize(size.x, size.y);
    bloom.setSize(quarter.x, quarter.y);
  };
  resize();

  return {
    look,
    bloom,
    resize,
    /** Builds the shaders `object` needs. They depend on the picture being drawn into, so choose it first. */
    prepare(object = scene) {
      renderer.setRenderTarget(sceneTarget);
      const ready = renderer.compileAsync(object, camera, scene);
      renderer.setRenderTarget(null);
      return ready;
    },
    render() {
      const { elements } = camera.projectionMatrix;
      depthParams.value.set(elements[14], elements[10]);
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);
      projectionScale.value.set(elements[0], elements[5]);
      composite.uniforms.uViewUp.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      if (look.uStrength.value > 0.001) {
        renderer.setRenderTarget(occlusionTarget);
        occlusion.render(renderer);
      }
      composite.uniforms.uBrightest.value = BRIGHTEST / renderer.toneMappingExposure;
      bloom.threshold = Math.max(BLOOM_THRESHOLD, 0.85 / renderer.toneMappingExposure);
      bloom.enabled = bloom.strength > 0.001;
      composer.render();
    },
    dispose() {
      sceneTarget.depthTexture?.dispose();
      sceneTarget.dispose();
      occlusionTarget.dispose();
      occlusion.material.dispose();
      occlusion.dispose();
      composite.material.dispose();
      bloom.dispose();
      output.dispose();
      fxaa.material.dispose();
      detail.material.dispose();
      composer.dispose();
    },
  };
}
