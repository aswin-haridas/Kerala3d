import { blendPresets } from '../environment/daylight.js';
import * as THREE from 'three';
import { nodes } from '../render/nodes.js';

// Per-TOD atmosphere calibration (linear scene radiance tuned against each preset's
// exposure and UnrealBloomPass threshold 1.15 so highlights never blow out).
const PRESETS = [
  // 0: Morning — bright tropical sunlit cumulus + silky cirrus + pale horizon mist
  {
    cloudBase: 0xd8e8f2,
    cloudShadow: 0x7b98b2,
    cloudRim: 0xffe8c2,
    cloudCoverage: 0.46,
    cloudSoftness: 0.24,
    cloudOpacity: 0.72,
    cloudGain: 1.48,
    cirrusOpacity: 0.34,
    cloudSpeed: 1.0,
    starStrength: 0.0,
    horizonCover: 0.18,
    mistColor: 0xcbe2ec,
    mistOpacity: 0.16,
    mistGain: 1.15,
    particleColor: 0xfff0c8,
    particleOpacity: 0.38,
    particleMode: 0.0, // 0 = sunlit pollen/dust, 1 = fireflies, 2 = monsoon spray
    birdOpacity: 0.72,
    birdColor: 0x20272e,
    rainOpacity: 0.0,
    rainColor: 0xcfe2f3,
  },
  // 1: Sunset — golden-apricot undersides, warm silver-gold linings, lavender shadow bellies
  {
    cloudBase: 0xd99b7a,
    cloudShadow: 0x524864,
    cloudRim: 0xf4b678,
    cloudCoverage: 0.50,
    cloudSoftness: 0.26,
    cloudOpacity: 0.78,
    cloudGain: 0.78,
    cirrusOpacity: 0.40,
    cloudSpeed: 0.85,
    starStrength: 0.05,
    horizonCover: 0.12,
    mistColor: 0xe2a882,
    mistOpacity: 0.18,
    mistGain: 0.62,
    particleColor: 0xffcf8a,
    particleOpacity: 0.44,
    particleMode: 0.0,
    birdOpacity: 0.82,
    birdColor: 0x1b161c,
    rainOpacity: 0.0,
    rainColor: 0xcfe2f3,
  },
  // 2: Evening — deep indigo dusk clouds with subtle blue-hour glow, stars, gentle fireflies
  {
    cloudBase: 0x2e4361,
    cloudShadow: 0x131d2c,
    cloudRim: 0x7da2cf,
    cloudCoverage: 0.40,
    cloudSoftness: 0.28,
    cloudOpacity: 0.62,
    cloudGain: 0.56,
    cirrusOpacity: 0.18,
    cloudSpeed: 0.55,
    starStrength: 0.85,
    horizonCover: 0.0,
    mistColor: 0x263a52,
    mistOpacity: 0.14,
    mistGain: 0.42,
    particleColor: 0xc8ff78,
    particleOpacity: 0.72,
    particleMode: 1.0,
    birdOpacity: 0.0,
    birdColor: 0x11151a,
    rainOpacity: 0.0,
    rainColor: 0xcfe2f3,
  },
  // 3: Monsoon — heavy layered slate storm decks, moody silver breaks, low scud mist, GPU rain
  {
    cloudBase: 0xb4bdc2,
    cloudShadow: 0x767f86,
    cloudRim: 0xb4c6d6,
    cloudCoverage: 0.78,
    cloudSoftness: 0.30,
    cloudOpacity: 0.92,
    cloudGain: 1.0,
    cirrusOpacity: 0.16,
    cloudSpeed: 2.15,
    starStrength: 0.0,
    horizonCover: 1.0,
    mistColor: 0x8f999e,
    mistOpacity: 0.26,
    mistGain: 0.5,
    particleColor: 0xcfe0ee,
    particleOpacity: 0.24,
    particleMode: 2.0,
    birdOpacity: 0.24,
    birdColor: 0x252c33,
    rainOpacity: 0.5,
    rainColor: 0xcfe2f3,
  },
];

// Deterministic PRNG so atmosphere layout is reproducible with zero GC churn.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLOUD_VERTEX = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w * 0.999999; // behind every hill, however far
  }
`;

const CLOUD_FRAGMENT = `
  varying vec3 vDir;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uCloudBase;
  uniform vec3 uCloudShadow;
  uniform vec3 uCloudRim;
  uniform vec3 uFogColor;
  uniform float uCoverage;
  uniform float uSoftness;
  uniform float uOpacity;
  uniform float uGain;
  uniform float uCirrusOpacity;
  uniform float uStarStrength;
  uniform float uHorizonCover;
  uniform float uDrift;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

  float fbmLow(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    v += a * vnoise(p); p = ROT * p * 2.06 + vec2(13.7, 7.3); a *= 0.50;
    v += a * vnoise(p); p = ROT * p * 2.03 + vec2(5.1, 19.4); a *= 0.50;
    v += a * vnoise(p); p = ROT * p * 2.02 + vec2(23.2, 3.8); a *= 0.50;
    v += a * vnoise(p);
    return v;
  }

  float fbmHigh(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    v += a * vnoise(p); p = ROT * p * 2.15 + vec2(9.2, 17.6); a *= 0.48;
    v += a * vnoise(p); p = ROT * p * 2.10 + vec2(2.4, 11.1); a *= 0.48;
    v += a * vnoise(p);
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    if (dir.y < -0.10) discard;

    float horizFade = smoothstep(0.0, 0.09, dir.y);
    float drift = 0.011 * uDrift;
    vec2 wind = vec2(drift, drift * 0.42);
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float safeSun = max(sunDot, 1e-4);
    float mie = (pow(safeSun, 7.0) * 0.65 + pow(safeSun, 22.0) * 0.55) * mix(1.0, 0.22, uHorizonCover);

    // Horizon overcast veil: seamlessly hides Three.js Sky's harsh white horizon band during Monsoon
    vec3 outCol = vec3(0.0);
    float outAlpha = 0.0;
    if (uHorizonCover > 0.005) {
      float veil = max(1.0 - smoothstep(0.04, 0.34, dir.y), 0.9 * smoothstep(0.5, 1.0, uHorizonCover)) * uHorizonCover;
      if (veil > 0.002) {
        outCol = uFogColor * mix(1.0, 0.94, uHorizonCover);
        outAlpha = clamp(veil, 0.0, 1.0);
      }
    }

    // Gentle stars at Evening peeking between clouds
    if (uStarStrength > 0.01 && dir.y > 0.06) {
      vec2 starUv = (dir.xz / (dir.y + 0.35)) * 135.0;
      vec2 sId = floor(starUv);
      vec2 sF = fract(starUv) - 0.5;
      float sRnd = hash21(sId);
      if (sRnd > 0.990) {
        vec2 sOff = vec2(hash21(sId + 3.1), hash21(sId + 9.7)) - 0.5;
        float sd = length(sF - sOff * 0.55);
        float twinkle = 0.72 + 0.28 * sin(uTime * (1.8 + sRnd * 3.0) + sRnd * 80.0);
        float star = smoothstep(0.11, 0.0, sd) * twinkle * smoothstep(0.06, 0.32, dir.y) * uStarStrength;
        vec3 starCol = mix(vec3(0.88, 0.93, 1.0), vec3(1.0, 0.92, 0.80), hash21(sId + 5.4)) * 0.95;
        float sa = clamp(star * 0.9, 0.0, 1.0);
        float newA = outAlpha + sa * (1.0 - outAlpha);
        outCol = (outCol * outAlpha * (1.0 - sa) + starCol * sa) / max(newA, 1e-4);
        outAlpha = clamp(newA, 0.0, 1.0);
      }
    }

    // Upper wispy tropical cirrus layer
    float elevHigh = max(dir.y, 0.085) + 0.20;
    vec2 uvHigh = (dir.xz / elevHigh) * 1.15 + wind * 0.52;
    uvHigh.x *= 1.38;
    float cirrusRaw = fbmHigh(uvHigh);
    float cirrus = smoothstep(0.50, 0.86, cirrusRaw) * uCirrusOpacity * smoothstep(0.02, 0.26, dir.y);
    if (cirrus > 0.002) {
      vec3 cCol = mix(uCloudBase, uCloudRim, 0.38 + mie * 0.45) * uGain * 0.95;
      float newA = outAlpha + cirrus * (1.0 - outAlpha);
      outCol = (outCol * outAlpha * (1.0 - cirrus) + cCol * cirrus) / max(newA, 1e-4);
      outAlpha = clamp(newA, 0.0, 1.0);
    }

    // Lower puffy drifting cumulus / monsoon stratus deck
    float elevLow = max(dir.y, 0.055) + 0.14;
    vec2 uvLow = (dir.xz / elevLow) * 1.62 + wind;
    float n = fbmLow(uvLow);
    float edgeLo = 0.72 - uCoverage * 0.52;
    float density = smoothstep(edgeLo, edgeLo + uSoftness, n);

    if (density > 0.003) {
      // Single offset density sample toward sun for cheap volumetric self-shadowing
      vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4, 1e-4)) * 0.18;
      float nSun = fbmLow(uvLow + sunStep);
      float lit = clamp((n - nSun) * 2.6 + 0.52, 0.0, 1.0);

      // Darker belly on thick dense patches, brighter crown & silver lining near sun
      float belly = smoothstep(0.25, 0.95, density);
      float shade = clamp(mix(0.22, 0.96, lit) * (1.0 - belly * 0.34), 0.0, 1.0);
      vec3 cloudCol = mix(uCloudShadow, uCloudBase, shade);

      float rim = (1.0 - density * 0.55) * smoothstep(0.0, 0.75, lit);
      float lining = (0.35 * rim + mie * (0.45 + 0.55 * (1.0 - density * 0.65)));
      cloudCol = mix(cloudCol, uCloudRim, clamp(lining * 0.78, 0.0, 0.92));

      // Blend cloud edges softly into horizon haze color so dome meets ground seamlessly
      cloudCol *= uGain;
      cloudCol = mix(uFogColor * 0.95, cloudCol, smoothstep(0.0, 0.12, dir.y));

      float cAlpha = clamp(density * uOpacity * horizFade, 0.0, 0.96);
      float newA = outAlpha + cAlpha * (1.0 - outAlpha);
      outCol = (outCol * outAlpha * (1.0 - cAlpha) + cloudCol * cAlpha) / max(newA, 1e-4);
      outAlpha = clamp(newA, 0.0, 1.0);
    }

    // Subtle 8-bit sky dithering to eliminate gradient banding
    float dither = (hash21(gl_FragCoord.xy + fract(uTime * 0.37)) - 0.5) * (1.2 / 255.0);
    outCol = max(outCol + dither, vec3(0.0));

    if (outAlpha < 0.002) discard;
    gl_FragColor = vec4(outCol, outAlpha);
  }
`;

const MIST_VERTEX = `
  attribute vec3 aAnchor;
  attribute vec2 aParams;
  varying vec2 vUv;
  varying float vFade;
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform float uWrapRadius;

  void main() {
    vUv = uv;
    float scale = aParams.x;
    float phase = aParams.y;
    float span = uWrapRadius * 2.0;

    // Wrap world-space anchor around camera so mist stays anchored in world with zero JS updates
    vec2 drift = vec2(uTime * (1.4 + mod(phase, 1.3)), uTime * 0.55);
    vec2 rel = mod(aAnchor.xz + drift - uCamPos.xz + uWrapRadius, span) - uWrapRadius;
    vec3 worldCenter = vec3(uCamPos.x + rel.x, aAnchor.y + sin(uTime * 0.18 + phase) * 0.8, uCamPos.z + rel.y);

    float dist = length(rel);
    vFade = smoothstep(42.0, 125.0, dist) * (1.0 - smoothstep(uWrapRadius * 0.62, uWrapRadius * 0.98, dist));

    // Yaw-only camera-facing billboard so wisps stay softly upright over water & fields
    vec2 toCam = normalize(uCamPos.xz - worldCenter.xz + vec2(1e-4));
    vec3 right = vec3(toCam.y, 0.0, -toCam.x);
    vec3 up = vec3(0.0, 1.0, 0.0);

    vec3 worldPos = worldCenter
      + right * (position.x * scale * 2.8)
      + up * (position.y * scale * 0.52);

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const MIST_FRAGMENT = `
  varying vec2 vUv;
  varying float vFade;
  uniform vec3 uMistColor;
  uniform float uMistOpacity;
  uniform float uMistGain;
  uniform float uTime;

  void main() {
    if (vFade < 0.005 || uMistOpacity < 0.004) discard;
    float x = abs(vUv.x - 0.5) * 2.0;
    float envX = smoothstep(1.0, 0.15, x);
    float envY = smoothstep(0.0, 0.38, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
    float wisp = 0.68 + 0.32 * sin(vUv.x * 11.0 + uTime * 0.12 + vUv.y * 4.5);
    float alpha = envX * envX * envY * wisp * vFade * uMistOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uMistColor * uMistGain, alpha);
  }
`;

const PARTICLE_VERTEX = `
  attribute vec3 aSeed;
  attribute float aPhase;
  varying float vAlpha;
  varying float vKind;
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform float uOpacity;
  uniform float uMode;
  uniform float uPixelRatio;

  void main() {
    vec3 box = vec3(52.0, 16.0, 52.0);
    float t = uTime;
    vec3 motion;
    if (uMode > 1.5) {
      // Monsoon drifting spray mist
      motion = vec3(-t * 2.8, -t * 3.4, t * 1.1);
    } else if (uMode > 0.5) {
      // Evening gentle firefly hover
      motion = vec3(sin(t * 0.35 + aPhase) * 1.8, sin(t * 0.52 + aPhase * 1.7) * 0.9, cos(t * 0.31 + aPhase * 0.9) * 1.8);
    } else {
      // Morning/Sunset warm drifting pollen/dust motes
      motion = vec3(t * 0.55 + sin(t * 0.25 + aPhase) * 1.2, sin(t * 0.38 + aPhase * 1.3) * 0.7, t * 0.28 + cos(t * 0.22 + aPhase) * 1.2);
    }

    vec3 rel = mod(aSeed * box + motion - uCamPos + box * 0.5, box) - box * 0.5;
    if (uMode > 0.5 && uMode < 1.5) {
      // Keep fireflies near lower greenery / roadside eye height
      rel.y = clamp(rel.y * 0.45 - 2.0, -5.5, 4.5);
    } else {
      rel.y -= 1.0;
    }

    vec3 worldPos = uCamPos + rel;
    vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
    float dist = -mvPos.z;

    float pulse = 1.0;
    float baseSize = 24.0;
    if (uMode > 1.5) {
      baseSize = 42.0;
      pulse = 0.55 + 0.45 * sin(t * 1.6 + aPhase);
    } else if (uMode > 0.5) {
      // Sparse gentle pulsing fireflies (only ~40% visible at any instant)
      float wave = sin(t * (1.1 + fract(aPhase) * 1.2) + aPhase * 3.1);
      pulse = smoothstep(0.15, 0.92, wave);
      baseSize = 34.0;
    } else {
      pulse = 0.6 + 0.4 * sin(t * 0.9 + aPhase * 2.1);
      baseSize = 20.0;
    }

    float distFade = smoothstep(2.0, 7.0, dist) * (1.0 - smoothstep(18.0, 30.0, dist));
    vAlpha = uOpacity * pulse * distFade;
    vKind = uMode;

    gl_PointSize = clamp((baseSize * uPixelRatio) / max(dist, 2.5), 1.5, 11.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAGMENT = `
  varying float vAlpha;
  varying float vKind;
  uniform vec3 uColor;

  void main() {
    if (vAlpha < 0.004) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c);
    if (d > 0.25) discard;
    float soft = vKind > 0.5 && vKind < 1.5
      ? exp(-d * 18.0) // crisp glowing core for fireflies
      : smoothstep(0.25, 0.0, d); // soft dust/spray puff
    float gain = vKind > 0.5 && vKind < 1.5 ? 1.4 : 1.0;
    gl_FragColor = vec4(uColor * gain, soft * vAlpha);
  }
`;

// A drop falls 7 to 10 m a second. The eye blurs it into a short streak, along its own path less the camera's.
const RAIN_VERTEX = `
  attribute vec4 aDrop;
  varying vec2 vSpot;
  varying float vAlpha;
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uCamMove;
  uniform float uOpacity;
  uniform float uWind;
  uniform float uTravel;
  uniform float uPixel;

  void main() {
    bool isNear = aDrop.w > 0.62;
    bool isFar = aDrop.w < 0.3;
    vec3 span = isNear ? vec3(12.0, 8.0, 12.0) : isFar ? vec3(70.0, 26.0, 70.0) : vec3(28.0, 15.0, 28.0);
    vec3 wind = vec3(-3.4, 0.0, 1.2);
    float fall = 7.0 + 3.0 * fract(aDrop.w * 17.3);
    vec3 moved = aDrop.xyz * span + wind * uTravel - vec3(0.0, uTime * fall, 0.0);
    vec3 rel = mod(moved - uCamPos + span * 0.5, span) - span * 0.5;
    if (isFar) rel.y += 5.0;
    vec3 streak = (wind * uWind - vec3(0.0, fall, 0.0) - uCamMove) * 0.03;
    streak *= min(1.0, 0.9 / length(streak));
    vec3 spot = rel + streak * position.y;
    float away = max(length(rel), 0.01);
    float real = 0.0035 + 0.0025 * fract(aDrop.w * 31.7);
    float wide = max(real, away * uPixel * 1.3);
    spot += normalize(cross(streak, rel)) * position.x * wide;
    float far = isNear ? 6.0 : isFar ? 35.0 : 14.0;
    float gust = 0.7 + 0.3 * sin((uCamPos.x + rel.x) * 0.13 + uTime * 0.9) * sin((uCamPos.z + rel.z) * 0.11 - uTime * 0.7);
    vAlpha = uOpacity * gust * smoothstep(0.7, 1.8, away) * (1.0 - smoothstep(far * 0.6, far, away)) * mix(0.45, 1.0, min(1.0, real / wide));
    vSpot = position.xy;
    gl_Position = projectionMatrix * viewMatrix * vec4(uCamPos + spot, 1.0);
  }
`;

const RAIN_FRAGMENT = `
  varying vec2 vSpot;
  varying float vAlpha;
  uniform vec3 uRainColor;
  void main() {
    float ends = smoothstep(0.0, 0.35, vSpot.y) * (1.0 - smoothstep(0.65, 1.0, vSpot.y));
    float alpha = vAlpha * ends * (1.0 - vSpot.x * vSpot.x);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uRainColor, alpha);
  }
`;

const BIRD_VERTEX = `
  attribute vec4 aOrbit; // x = radius, y = height, z = angularSpeed, w = phase
  varying float vFade;
  uniform float uTime;
  uniform vec3 uCamPos;

  void main() {
    float r = aOrbit.x;
    float h = aOrbit.y;
    float spd = aOrbit.z;
    float ph = aOrbit.w;
    float ang = uTime * spd + ph;

    // Gentle flock drift in world XZ, wrapped loosely around camera so sky always has life
    float span = 460.0;
    vec2 center = mod(vec2(ph * 73.0, ph * 41.0) - uCamPos.xz + span * 0.5, span) - span * 0.5;
    vec3 worldCenter = vec3(
      uCamPos.x + center.x + cos(ang) * r,
      h + sin(uTime * 0.25 + ph) * 3.5,
      uCamPos.z + center.y + sin(ang) * r
    );

    // Heading tangent along circular thermal orbit
    vec2 fwd = normalize(vec2(-sin(ang), cos(ang)) * sign(spd));
    vec2 right = vec2(fwd.y, -fwd.x);

    // Alternate calm gliding with slow lazy wingbeats
    float glideGate = smoothstep(0.1, 0.8, sin(uTime * 0.45 + ph * 2.3));
    float flap = sin(uTime * (4.6 + fract(ph) * 1.4) + ph * 7.0) * (0.28 + 0.55 * glideGate);
    vec3 local = position;
    local.y += abs(local.x) * flap;
    // Slight bank into the thermal turn
    local.y += local.x * 0.18 * sign(spd);

    vec3 worldPos = worldCenter
      + vec3(right.x, 0.0, right.y) * local.x
      + vec3(0.0, local.y, 0.0)
      + vec3(fwd.x, 0.0, fwd.y) * local.z;

    float d = length(worldCenter.xz - uCamPos.xz);
    vFade = 1.0 - smoothstep(190.0, 290.0, d);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const BIRD_FRAGMENT = `
  varying float vFade;
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float alpha = uOpacity * vFade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const skyMaterial = (kind, look) => (nodes ? nodes.airMaterial(kind, look) : new THREE.ShaderMaterial(look));

function createCloudDome() {
  const geo = new THREE.SphereGeometry(2600, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const mat = skyMaterial('clouds', {
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
      uCloudBase: { value: new THREE.Color(PRESETS[0].cloudBase) },
      uCloudShadow: { value: new THREE.Color(PRESETS[0].cloudShadow) },
      uCloudRim: { value: new THREE.Color(PRESETS[0].cloudRim) },
      uFogColor: { value: new THREE.Color(0xb7d4e2) },
      uCoverage: { value: PRESETS[0].cloudCoverage },
      uSoftness: { value: PRESETS[0].cloudSoftness },
      uOpacity: { value: PRESETS[0].cloudOpacity },
      uGain: { value: PRESETS[0].cloudGain },
      uCirrusOpacity: { value: PRESETS[0].cirrusOpacity },
      uStarStrength: { value: PRESETS[0].starStrength },
      uHorizonCover: { value: PRESETS[0].horizonCover },
      uDrift: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.name = 'atmosphere-clouds';
  return mesh;
}

function createMistWisps() {
  const MIST_COUNT = 26;
  const WRAP_RADIUS = 320;
  const rnd = mulberry32(4207);
  const baseGeo = new THREE.PlaneGeometry(1, 1);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseGeo.index;
  instGeo.attributes.position = baseGeo.attributes.position;
  instGeo.attributes.uv = baseGeo.attributes.uv;
  baseGeo.dispose();

  const anchors = new Float32Array(MIST_COUNT * 3);
  const params = new Float32Array(MIST_COUNT * 2);
  for (let i = 0; i < MIST_COUNT; i++) {
    const angle = (i / MIST_COUNT) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const rad = 55 + rnd() * (WRAP_RADIUS - 65);
    anchors[i * 3] = Math.cos(angle) * rad;
    anchors[i * 3 + 1] = 2.6 + rnd() * 7.5;
    anchors[i * 3 + 2] = Math.sin(angle) * rad;
    params[i * 2] = 28 + rnd() * 42;
    params[i * 2 + 1] = rnd() * Math.PI * 2;
  }
  instGeo.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchors, 3));
  instGeo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 2));
  instGeo.instanceCount = MIST_COUNT;

  const mat = skyMaterial('mist', {
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uWrapRadius: { value: WRAP_RADIUS },
      uMistColor: { value: new THREE.Color(PRESETS[0].mistColor) },
      uMistOpacity: { value: PRESETS[0].mistOpacity },
      uMistGain: { value: PRESETS[0].mistGain },
    },
  });
  const mesh = nodes ? nodes.driftingMist(instGeo, mat) : new THREE.Mesh(instGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'atmosphere-mist';
  return mesh;
}

function createLifeParticles() {
  const COUNT = 220;
  const rnd = mulberry32(8813);
  const pos = new Float32Array(COUNT * 3);
  const seeds = new Float32Array(COUNT * 3);
  const phases = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    seeds[i * 3] = rnd();
    seeds[i * 3 + 1] = rnd();
    seeds[i * 3 + 2] = rnd();
    phases[i] = rnd() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = skyMaterial('particles', {
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color(PRESETS[0].particleColor) },
      uOpacity: { value: PRESETS[0].particleOpacity },
      uMode: { value: PRESETS[0].particleMode },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
    },
  });
  const points = nodes ? nodes.spritePoints(geo, mat) : new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.name = 'atmosphere-particles';
  return points;
}

const RAINDROPS = 14000;
function createRain() {
  const random = mulberry32(1903);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('aDrop', new THREE.InstancedBufferAttribute(Float32Array.from({ length: RAINDROPS * 4 }, random), 4));
  geometry.instanceCount = RAINDROPS;
  const material = skyMaterial('rain', {
    vertexShader: RAIN_VERTEX,
    fragmentShader: RAIN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uCamMove: { value: new THREE.Vector3() },
      uOpacity: { value: 0 },
      uWind: { value: 0 },
      uTravel: { value: 0 },
      uPixel: { value: 0.001 },
      uRainColor: { value: new THREE.Color() },
    },
  });
  const rain = new THREE.Mesh(geometry, material);
  rain.frustumCulled = false;
  rain.visible = false;
  rain.renderOrder = 4;
  rain.name = 'atmosphere-rain';
  return rain;
}

function createBirdFlock() {
  const COUNT = 18;
  const rnd = mulberry32(5521);
  // Stylized kite/crow silhouette: 2 wings + slight swept tail (4 triangles, double-sided)
  const verts = new Float32Array([
    0.0, 0.0, 0.55,   -1.35, 0.06, -0.20,  -0.18, 0.0, -0.45,
    0.0, 0.0, 0.55,    0.18, 0.0, -0.45,    1.35, 0.06, -0.20,
    -0.18, 0.0, -0.45, 0.0, 0.0, 0.55,      0.18, 0.0, -0.45,
    -0.18, 0.0, -0.45, 0.0, 0.0, -0.92,     0.18, 0.0, -0.45,
  ]);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  const orbits = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    orbits[i * 4] = 18 + rnd() * 44;              // thermal radius
    orbits[i * 4 + 1] = 58 + rnd() * 68;          // altitude
    orbits[i * 4 + 2] = dir * (0.14 + rnd() * 0.16); // angular speed
    orbits[i * 4 + 3] = rnd() * Math.PI * 2;      // phase
  }
  instGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbits, 4));
  instGeo.instanceCount = COUNT;

  const mat = skyMaterial('birds', {
    vertexShader: BIRD_VERTEX,
    fragmentShader: BIRD_FRAGMENT,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color(PRESETS[0].birdColor) },
      uOpacity: { value: PRESETS[0].birdOpacity },
    },
  });
  const mesh = new THREE.Mesh(instGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'atmosphere-birds';
  return mesh;
}

/** How bright the picture is being shown. Shared by the sky and by water that mirrors it. */
export const SKY_EXPOSURE = { value: 1 };

export const WITHOUT_GLARE = `
  const float GLARE_START = 0.28;
  const float GLARE_ROOM = 0.5;
  vec3 withoutGlare(vec3 sky, float exposure) {
    float light = dot(sky, vec3(0.2126, 0.7152, 0.0722)) * exposure;
    float over = max(light - GLARE_START, 0.0);
    return sky * (light - over + GLARE_ROOM * over / (over + GLARE_ROOM)) / max(light, 1e-4);
  }
`;

export function softenSkyGlare(material) {
  if (nodes) {
    nodes.softenSkyGlare(material);
    return;
  }
  material.uniforms.uExposure = SKY_EXPOSURE;
  material.fragmentShader = material.fragmentShader
    .replace('void main() {', `
      uniform float uExposure;
      ${WITHOUT_GLARE}
      void main() {`)
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( withoutGlare( texColor, uExposure ), 1.0 );');
}

export function createAtmosphere(scene) {
  const clouds = createCloudDome();
  const mist = createMistWisps();
  const particles = createLifeParticles();
  const rain = createRain();
  const lastCamera = new THREE.Vector3();
  const moved = new THREE.Vector3();
  const birds = createBirdFlock();

  scene.add(clouds);
  scene.add(mist);
  scene.add(particles);
  scene.add(rain);
  scene.add(birds);

  const tint = new THREE.Color();
  let active = PRESETS[0];
  let drift = 0;
  let lastTime = 0;

  return {
    setTime(light, sunDir, fogHex, weather) {
      const p = blendPresets(PRESETS, light.weights, [
        'cloudBase', 'cloudShadow', 'cloudRim', 'mistColor', 'particleColor', 'birdColor', 'rainColor',
      ]);
      active = p;
      p.cloudCoverage += (PRESETS[3].cloudCoverage - p.cloudCoverage) * light.cover;
      p.horizonCover += (1 - p.horizonCover) * weather.mist;
      p.starStrength *= 1 - light.cover;
      p.mistOpacity = Math.min(1, p.mistOpacity + 0.55 * weather.mist);
      p.rainOpacity = PRESETS[3].rainOpacity * weather.rain;
      p.particleMode = weather.rain > 0.25 ? 2 : light.night > 0.5 ? 1 : 0;
      p.birdOpacity *= 1 - weather.rain;

      const cu = clouds.material.uniforms;
      cu.uSunDir.value.copy(sunDir).normalize();
      cu.uCloudBase.value.setHex(p.cloudBase);
      cu.uCloudShadow.value.setHex(p.cloudShadow);
      cu.uCloudRim.value.setHex(p.cloudRim);
      cu.uFogColor.value.setHex(fogHex);
      cu.uCoverage.value = p.cloudCoverage;
      cu.uSoftness.value = p.cloudSoftness;
      cu.uOpacity.value = p.cloudOpacity;
      cu.uGain.value = p.cloudGain;
      cu.uCirrusOpacity.value = p.cirrusOpacity;
      cu.uStarStrength.value = p.starStrength;
      cu.uHorizonCover.value = p.horizonCover;
      p.cloudSpeed *= 0.7 + weather.wind;

      const mu = mist.material.uniforms;
      mu.uMistColor.value.setHex(p.mistColor);
      mu.uMistOpacity.value = p.mistOpacity;
      mu.uMistGain.value = p.mistGain;

      const pu = particles.material.uniforms;
      pu.uColor.value.setHex(p.particleColor);
      pu.uOpacity.value = p.particleOpacity;
      pu.uMode.value = p.particleMode;

      const ru = rain.material.uniforms;
      ru.uOpacity.value = p.rainOpacity;
      ru.uWind.value = weather.wind;
      // Water shows the sky it hangs in, so rain is a little brighter than the haze behind it.
      ru.uRainColor.value.setHex(fogHex).lerp(tint.setHex(p.rainColor), 0.3);
      rain.geometry.instanceCount = Math.round(RAINDROPS * Math.min(1, 0.2 + 0.8 * weather.rain));

      const bu = birds.material.uniforms;
      bu.uColor.value.setHex(p.birdColor);
      bu.uOpacity.value = p.birdOpacity;
    },

    setPixelRatio(ratio) {
      particles.material.uniforms.uPixelRatio.value = Math.min(ratio || 1, 1.5);
    },

    update(time, camera, mapView, sunDir) {
      const visible = !mapView;
      clouds.visible = visible;
      mist.visible = visible && active.mistOpacity > 0.004;
      particles.visible = visible && active.particleOpacity > 0.004;
      birds.visible = visible && active.birdOpacity > 0.01;
      rain.visible = visible && active.rainOpacity > 0.01;

      if (!visible) return;

      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;

      clouds.position.set(cx, cy, cz);
      const cu = clouds.material.uniforms;
      const dt = Math.min(time - lastTime, 0.1);
      drift += dt * active.cloudSpeed;
      lastTime = time;
      cu.uTime.value = time;
      cu.uDrift.value = drift;
      if (sunDir) cu.uSunDir.value.copy(sunDir);

      if (mist.visible) {
        const mu = mist.material.uniforms;
        mu.uTime.value = time;
        mu.uCamPos.value.set(cx, cy, cz);
      }

      if (particles.visible) {
        const pu = particles.material.uniforms;
        pu.uTime.value = time;
        pu.uCamPos.value.set(cx, cy, cz);
      }

      if (rain.visible) {
        const ru = rain.material.uniforms;
        ru.uTime.value = time;
        ru.uTravel.value += dt * ru.uWind.value;
        ru.uCamPos.value.set(cx, cy, cz);
        ru.uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / window.innerHeight;
        moved.set(cx, cy, cz).sub(lastCamera).divideScalar(Math.max(dt, 1e-3));
        if (moved.length() < 90) ru.uCamMove.value.lerp(moved, 0.2); // not when the camera jumps
      }
      lastCamera.set(cx, cy, cz);

      if (birds.visible) {
        const bu = birds.material.uniforms;
        bu.uTime.value = time;
        bu.uCamPos.value.set(cx, cy, cz);
      }
    },

    dispose() {
      [clouds, mist, particles, rain, birds].forEach((obj) => {
        scene.remove(obj);
        obj.geometry.dispose();
        obj.material.dispose();
      });
    },
  };
}
