import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const EDGE_SAMPLES = 4;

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
  const int SAMPLES = 14;
  const float RADIUS = 1.1;
  void main() {
    vec3 spot = viewAt(vUv);
    float distance = -spot.z;
    if (distance > 160.0) { gl_FragColor = vec4(1.0); return; }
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
    gl_FragColor = vec4(vec3(mix(light, 1.0, smoothstep(90.0, 160.0, distance))), 1.0);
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
  uniform float uContact;
  uniform vec3 uBalance;
  ${VIEW_FROM_DEPTH}
  float softOcclusion() {
    float here = viewAt(vUv).z;
    float total = 0.0;
    float weights = 0.0001;
    for (int x = 0; x < 4; x++) {
      for (int y = 0; y < 4; y++) {
        vec2 at = vUv + (vec2(float(x), float(y)) - 1.5) * uOcclusionTexel;
        float weight = exp(-abs(viewAt(at).z - here) * 8.0 / (1.0 - here * 0.08));
        total += texture2D(tOcclusion, at).r * weight;
        weights += weight;
      }
    }
    return weights > 0.01 ? total / weights : 1.0;
  }
  void main() {
    vec3 color = max(texture2D(tScene, vUv).rgb, vec3(0.0));
    if (uStrength > 0.001) {
      color *= mix(1.0, pow(softOcclusion(), uContact), uStrength);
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
  uniform vec2 uSunSide;
  const int TAPS = 16;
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
    for (int i = 0; i < TAPS; i++) {
      float angle = float(i) * 2.3999632;
      float reach = 0.035 * sqrt((float(i) + 1.0) / float(TAPS));
      float there = lightAt(vUv + vec2(cos(angle) * pixel.x / pixel.y, sin(angle)) * reach);
      float weight = exp(-abs(there - light) * 5.0);
      around += there * weight;
      weights += weight;
    }
    float midtone = 1.0 - pow(abs(light * 2.0 - 1.0), 3.0);
    float fine = clamp(light - dot(beside, vec4(0.25)), -0.06, 0.06);
    vec2 slope = clamp(vec2(beside.x - beside.y, beside.z - beside.w), -0.12, 0.12);
    float relief = -dot(slope, uSunSide) * 0.55;
    float rich = light + fine * 0.5 + (relief + (light - around / weights) * 1.15) * midtone;
    rich = mix(rich, smoothstep(0.0, 0.92, rich), 0.3);
    color *= clamp(rich / max(light, 0.02), 0.45, 1.6);
    gl_FragColor = vec4(mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, 1.1), 1.0);
  }
`;

const screenMaterial = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false,
});

export function createPipeline(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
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
    uContact: { value: 1 },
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
  const composer = new EffectComposer(renderer);
  const detail = new ShaderPass(screenMaterial(DETAIL_FRAGMENT, { tDiffuse: { value: null }, uSunSide: { value: new THREE.Vector2() } }));
  [composite, bloom, new OutputPass(), detail].forEach((pass) => composer.addPass(pass));

  const resize = () => {
    renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(size.x, size.y);
    const half = size.clone().multiplyScalar(0.5).floor().max(new THREE.Vector2(1, 1));
    occlusionTarget.setSize(half.x, half.y);
    composite.uniforms.uOcclusionTexel.value.set(1 / half.x, 1 / half.y);
    composite.uniforms.uAspect.value = size.x / size.y;
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
    bloom.setSize(half.x, half.y);
  };
  resize();

  return {
    look,
    bloom,
    detail,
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
      renderer.setRenderTarget(null);
      composer.render();
    },
  };
}
