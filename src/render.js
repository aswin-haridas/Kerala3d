import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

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
  uniform mat4 uInverseProjection;
  vec3 viewAt(vec2 uv) {
    vec2 size = vec2(textureSize(tDepth, 0));
    vec2 pixel = clamp(floor(uv * size), vec2(0.0), size - 1.0);
    float depth = texelFetch(tDepth, ivec2(pixel), 0).r;
    vec4 spot = uInverseProjection * vec4(vec3((pixel + 0.5) / size, depth) * 2.0 - 1.0, 1.0);
    return spot.xyz / spot.w;
  }
  vec3 nearestStep(vec3 spot, vec2 stride) {
    vec3 ahead = viewAt(vUv + stride) - spot;
    vec3 behind = spot - viewAt(vUv - stride);
    return abs(ahead.z) < abs(behind.z) ? ahead : behind;
  }
`;

const OCCLUSION_FRAGMENT = `
  varying vec2 vUv;
  uniform vec2 uProjectionScale;
  ${VIEW_FROM_DEPTH}
  const int SAMPLES = 8;
  const float RADIUS = 1.1;
  void main() {
    vec3 spot = viewAt(vUv);
    float distance = -spot.z;
    if (distance > 140.0) { gl_FragColor = vec4(1.0); return; }
    vec2 pixel = 2.0 / vec2(textureSize(tDepth, 0));
    vec3 normal = normalize(cross(nearestStep(spot, vec2(pixel.x, 0.0)), nearestStep(spot, vec2(0.0, pixel.y))));
    float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float reach = max(RADIUS, distance * 0.025);
    vec2 span = min(uProjectionScale * reach * 0.5 / distance, vec2(0.16));
    float occluded = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float along = (float(i) + 0.5) / float(SAMPLES);
      float angle = spin + float(i) * 2.3999632;
      vec3 offset = viewAt(clamp(vUv + vec2(cos(angle), sin(angle)) * sqrt(along) * span, 0.001, 0.999)) - spot;
      float squared = dot(offset, offset);
      float facing = max(0.0, dot(offset, normal) - 0.012 - distance * 0.0016);
      occluded += facing / (squared + 0.04) * max(0.0, 1.0 - squared / (reach * reach));
    }
    float light = clamp(1.0 - occluded * 2.6 / float(SAMPLES), 0.42, 1.0);
    gl_FragColor = vec4(vec3(mix(light, 1.0, smoothstep(75.0, 140.0, distance))), 1.0);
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
  uniform float uStrength;
  uniform vec3 uBalance;
  ${VIEW_FROM_DEPTH}
  float softOcclusion() {
    float here = viewAt(vUv).z;
    float invScale = 8.0 / (1.0 - here * 0.08);
    float total = texture2D(tOcclusion, vUv).r;
    float weights = 1.0;
    vec2 step = uOcclusionTexel * 1.25;
    vec2 at0 = vUv + vec2(step.x, 0.0);
    vec2 at1 = vUv - vec2(step.x, 0.0);
    vec2 at2 = vUv + vec2(0.0, step.y);
    vec2 at3 = vUv - vec2(0.0, step.y);
    float w0 = exp(-abs(viewAt(at0).z - here) * invScale);
    float w1 = exp(-abs(viewAt(at1).z - here) * invScale);
    float w2 = exp(-abs(viewAt(at2).z - here) * invScale);
    float w3 = exp(-abs(viewAt(at3).z - here) * invScale);
    total += texture2D(tOcclusion, at0).r * w0;
    total += texture2D(tOcclusion, at1).r * w1;
    total += texture2D(tOcclusion, at2).r * w2;
    total += texture2D(tOcclusion, at3).r * w3;
    weights += w0 + w1 + w2 + w3;
    return total / weights;
  }
  void main() {
    vec3 color = max(texture2D(tScene, vUv).rgb, vec3(0.0));
    if (uStrength > 0.001) {
      color *= mix(1.0, softOcclusion(), uStrength);
      float sunDistance = length((vUv - uSunScreen) * vec2(uAspect, 1.0));
      color += uSunColor * exp(-sunDistance * 3.8) * uSunStrength * uStrength * 0.4;
      color *= mix(vec3(1.0), uBalance, uStrength);
      vec2 edge = vUv - 0.5;
      color *= 1.0 - dot(edge, edge) * 0.28 * uStrength;
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

const DETAIL_FRAGMENT = `
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  const int TAPS = 6;
  float lightAt(vec2 uv) { return dot(texture2D(tDiffuse, uv).rgb, vec3(0.299, 0.587, 0.114)); }
  void main() {
    vec2 pixel = 1.0 / vec2(textureSize(tDiffuse, 0));
    vec3 color = clamp(texture2D(tDiffuse, vUv).rgb, 0.0, 1.0);
    float light = dot(color, vec3(0.299, 0.587, 0.114));
    vec4 beside = vec4(
      lightAt(vUv + vec2(pixel.x, 0.0)), lightAt(vUv - vec2(pixel.x, 0.0)),
      lightAt(vUv + vec2(0.0, pixel.y)), lightAt(vUv - vec2(0.0, pixel.y))
    );
    float around = light;
    float weights = 1.0;
    float aspect = pixel.x / pixel.y;
    for (int i = 0; i < TAPS; i++) {
      float angle = float(i) * 2.3999632;
      float reach = 0.035 * sqrt((float(i) + 1.0) / float(TAPS));
      float there = lightAt(vUv + vec2(cos(angle) * aspect, sin(angle)) * reach);
      float weight = exp(-abs(there - light) * 5.0);
      around += there * weight;
      weights += weight;
    }
    float midtone = 1.0 - pow(abs(light * 2.0 - 1.0), 3.0);
    float fine = clamp(light - dot(beside, vec4(0.25)), -0.06, 0.06);
    float rich = light + fine * 0.4 + (light - around / weights) * 0.35 * midtone;
    gl_FragColor = vec4(color * clamp(rich / max(light, 0.02), 0.75, 1.3), 1.0);
  }
`;

const screenMaterial = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false,
});

export function createPipeline(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const half = new THREE.Vector2(1, 1);
  const quarter = new THREE.Vector2(1, 1);
  const sceneTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: EDGE_SAMPLES,
    depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.FloatType),
  });
  const occlusionTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const depth = {
    tDepth: { value: sceneTarget.depthTexture },
    uInverseProjection: { value: camera.projectionMatrixInverse },
  };
  const occlusion = new FullScreenQuad(screenMaterial(OCCLUSION_FRAGMENT, { ...depth, uProjectionScale: { value: new THREE.Vector2() } }));
  const look = {
    uSunScreen: { value: new THREE.Vector2(0.5, 0.7) },
    uSunColor: { value: new THREE.Color(0xfff5dc) },
    uSunStrength: { value: 0 },
    uStrength: { value: 1 },
    uBalance: { value: new THREE.Vector3(1, 1, 1) },
  };
  const composite = new ShaderPass(screenMaterial(COMPOSITE_FRAGMENT, {
    ...depth,
    ...look,
    tScene: { value: sceneTarget.texture },
    tOcclusion: { value: occlusionTarget.texture },
    uOcclusionTexel: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
  }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.08, 0.32, 9);
  const output = new OutputPass();
  const detail = new ShaderPass(screenMaterial(DETAIL_FRAGMENT, { tDiffuse: { value: null } }));
  const composer = new EffectComposer(renderer);
  [composite, bloom, output, detail].forEach((pass) => composer.addPass(pass));

  const resize = () => {
    renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(size.x, size.y);
    half.set(Math.max(1, Math.floor(size.x * 0.5)), Math.max(1, Math.floor(size.y * 0.5)));
    quarter.set(Math.max(1, Math.floor(size.x * 0.25)), Math.max(1, Math.floor(size.y * 0.25)));
    occlusionTarget.setSize(half.x, half.y);
    composite.uniforms.uOcclusionTexel.value.set(1 / half.x, 1 / half.y);
    composite.uniforms.uAspect.value = size.x / size.y;
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
    bloom.setSize(quarter.x, quarter.y);
  };
  resize();

  return {
    look,
    bloom,
    resize,
    render() {
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);
      if (look.uStrength.value > 0.001) {
        const { elements } = camera.projectionMatrix;
        occlusion.material.uniforms.uProjectionScale.value.set(elements[0], elements[5]);
        renderer.setRenderTarget(occlusionTarget);
        occlusion.render(renderer);
      }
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
      detail.material.dispose();
      composer.dispose();
    },
  };
}
