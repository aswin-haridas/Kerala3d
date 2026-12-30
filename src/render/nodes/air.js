import { Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LineSegments, Mesh, NodeMaterial, PlaneGeometry } from 'three/webgpu';
import {
  abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, exp, float, floor, Fn, fract, If, instancedArray, instanceIndex, length, max, mix, mod, modelViewMatrix, normalize, positionGeometry,
  positionLocal, screenCoordinate, screenSize, select, sign, sin, smoothstep, step, uniform, uv, varying, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { createClock, everyFrame } from './simulate.js';
import { worldNoise } from './surface.js';

const project = (spot) => cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(spot, 1));

const hash21 = Fn(([p]) => {
  const q = fract(p.mul(vec2(123.34, 456.21))).toVar();
  q.addAssign(dot(q, q.add(45.32)));
  return fract(q.x.mul(q.y));
}).setLayout({ name: 'skyHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

const vnoise = Fn(([p]) => {
  const i = floor(p).toVar();
  const t = fract(p).toVar();
  const f = t.mul(t).mul(float(3).sub(t.mul(2))).toVar();
  return mix(mix(hash21(i), hash21(i.add(vec2(1, 0))), f.x), mix(hash21(i.add(vec2(0, 1))), hash21(i.add(vec2(1, 1))), f.x), f.y);
}).setLayout({ name: 'skyNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

const layered = (name, octaves) => Fn(([at]) => {
  const p = at.toVar();
  const total = float(0).toVar();
  octaves.forEach(([weight, scale, dx, dy]) => {
    total.addAssign(vnoise(p).mul(weight));
    if (scale) p.assign(vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6))).mul(scale).add(vec2(dx, dy)));
  });
  return total;
}).setLayout({ name, type: 'float', inputs: [{ name: 'at', type: 'vec2' }] });
const lowClouds = layered('lowClouds', [[0.52, 2.06, 13.7, 7.3], [0.26, 2.03, 5.1, 19.4], [0.13, 2.02, 23.2, 3.8], [0.065]]);
const highClouds = layered('highClouds', [[0.55, 2.15, 9.2, 17.6], [0.264, 2.10, 2.4, 11.1], [0.12672]]);

function clouds(u) {
  const vertexNode = Fn(() => {
    const at = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionGeometry, 1)).toVar();
    return vec4(at.xy, at.w.mul(0.999999), at.w);
  })();
  const fragmentNode = Fn(() => {
    const dir = normalize(varying(positionGeometry.normalize())).toVar();
    dir.y.lessThan(-0.1).discard();
    const color = vec3(0).toVar();
    const alpha = float(0).toVar();
    const over = (layer, amount) => {
      const next = alpha.add(amount.mul(alpha.oneMinus())).toVar();
      color.assign(color.mul(alpha).mul(amount.oneMinus()).add(layer.mul(amount)).div(max(next, 1e-4)));
      alpha.assign(clamp(next, 0, 1));
    };
    const wind = vec2(1, 0.42).mul(u.uDrift.mul(0.011)).toVar();
    const toSun = max(dot(dir, normalize(u.uSunDir)), 1e-4).toVar();
    const mie = toSun.pow(7).mul(0.65).add(toSun.pow(22).mul(0.55)).mul(mix(1, 0.22, u.uHorizonCover)).toVar();

    const veil = max(smoothstep(0.04, 0.34, dir.y).oneMinus(), smoothstep(0.5, 1, u.uHorizonCover).mul(0.9)).mul(u.uHorizonCover).toVar();
    If(u.uHorizonCover.greaterThan(0.005).and(veil.greaterThan(0.002)), () => {
      color.assign(u.uFogColor.mul(mix(1, 0.94, u.uHorizonCover)));
      alpha.assign(clamp(veil, 0, 1));
    });

    If(u.uStarStrength.greaterThan(0.01).and(dir.y.greaterThan(0.06)), () => {
      const at = dir.xz.div(dir.y.add(0.35)).mul(135).toVar();
      const cell = floor(at).toVar();
      const chance = hash21(cell).toVar();
      If(chance.greaterThan(0.99), () => {
        const shift = vec2(hash21(cell.add(3.1)), hash21(cell.add(9.7))).sub(0.5);
        const reach = length(fract(at).sub(0.5).sub(shift.mul(0.55)));
        const twinkle = sin(u.uTime.mul(chance.mul(3).add(1.8)).add(chance.mul(80))).mul(0.28).add(0.72);
        const star = smoothstep(0, 0.11, reach).oneMinus().mul(twinkle).mul(smoothstep(0.06, 0.32, dir.y)).mul(u.uStarStrength);
        over(mix(vec3(0.88, 0.93, 1), vec3(1, 0.92, 0.8), hash21(cell.add(5.4))).mul(0.95), clamp(star.mul(0.9), 0, 1).toVar());
      });
    });

    const highAt = dir.xz.div(max(dir.y, 0.085).add(0.2)).mul(1.15).add(wind.mul(0.52)).mul(vec2(1.38, 1));
    const cirrus = smoothstep(0.5, 0.86, highClouds(highAt)).mul(u.uCirrusOpacity).mul(smoothstep(0.02, 0.26, dir.y)).toVar();
    If(cirrus.greaterThan(0.002), () => {
      over(mix(u.uCloudBase, u.uCloudRim, mie.mul(0.45).add(0.38)).mul(u.uGain).mul(0.95), cirrus);
    });

    const lowAt = dir.xz.div(max(dir.y, 0.055).add(0.14)).mul(1.62).add(wind).toVar();
    const thickness = lowClouds(lowAt).toVar();
    const edge = u.uCoverage.mul(0.52).oneMinus().sub(0.28).toVar();
    const density = smoothstep(edge, edge.add(u.uSoftness), thickness).toVar();
    If(density.greaterThan(0.003), () => {
      const sunward = lowClouds(lowAt.add(normalize(u.uSunDir.xz.add(1e-4)).mul(0.18)));
      const lit = clamp(thickness.sub(sunward).mul(2.6).add(0.52), 0, 1).toVar();
      const shade = clamp(mix(0.22, 0.96, lit).mul(smoothstep(0.25, 0.95, density).mul(0.34).oneMinus()), 0, 1);
      const rim = density.mul(0.55).oneMinus().mul(smoothstep(0, 0.75, lit));
      const lining = rim.mul(0.35).add(mie.mul(density.mul(0.65).oneMinus().mul(0.55).add(0.45)));
      const puff = mix(mix(u.uCloudShadow, u.uCloudBase, shade), u.uCloudRim, clamp(lining.mul(0.78), 0, 0.92)).mul(u.uGain);
      const hazed = mix(u.uFogColor.mul(0.95), puff, smoothstep(0, 0.12, dir.y));
      over(hazed, clamp(density.mul(u.uOpacity).mul(smoothstep(0, 0.09, dir.y)), 0, 0.96).toVar());
    });

    const dither = hash21(screenCoordinate.xy.add(fract(u.uTime.mul(0.37)))).sub(0.5).mul(1.2 / 255);
    alpha.lessThan(0.002).discard();
    return vec4(max(color.add(dither), 0), alpha);
  })();
  return { vertexNode, fragmentNode };
}

const wrapAround = (spot, camera, span) => mod(spot.sub(camera).add(span.mul(0.5)), span).sub(span.mul(0.5));

const mistFade = varyingProperty('float', 'vMistFade');

function mist(u) {
  const fragmentNode = Fn(() => {
    const at = uv();
    const side = smoothstep(0.15, 1, abs(at.x.sub(0.5)).mul(2)).oneMinus();
    const height = smoothstep(0, 0.38, at.y).mul(smoothstep(0.42, 1, at.y).oneMinus());
    const wisp = sin(at.x.mul(11).add(u.uTime.mul(0.12)).add(at.y.mul(4.5))).mul(0.32).add(0.68);
    const alpha = side.mul(side).mul(height).mul(wisp).mul(mistFade).mul(u.uMistOpacity).toVar();
    alpha.lessThan(0.003).discard();
    return vec4(u.uMistColor.mul(u.uMistGain), alpha);
  })();
  return { fragmentNode };
}

function simulateWhileVisible(mesh, step) {
  const clock = createClock();
  const { uTime } = mesh.material.uniforms;
  const passed = uniform(0);
  const advance = step(passed);
  everyFrame((renderer) => {
    if (!mesh.visible) return;
    passed.value = clock(uTime.value);
    renderer.compute(advance);
  });
  return mesh;
}

export function driftingMist(geometry, material) {
  const u = material.uniforms;
  const { array: anchors, count } = geometry.getAttribute('aAnchor');
  const wisps = instancedArray(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 < 3 ? anchors[Math.floor(i / 4) * 3 + (i % 4)] : 0)), 'vec4');
  const wisp = wisps.toAttribute();
  const [scale, phase] = [attribute('aParams', 'vec2').x, attribute('aParams', 'vec2').y];
  material.vertexNode = Fn(() => {
    const centre = vec3(wisp.x, wisp.y.add(sin(u.uTime.mul(0.18).add(phase)).mul(0.8)), wisp.z).toVar();
    mistFade.assign(wisp.w);
    const toCamera = normalize(u.uCamPos.xz.sub(centre.xz).add(1e-4)).toVar();
    const across = vec3(toCamera.y, 0, toCamera.x.negate()).mul(positionGeometry.x.mul(scale).mul(2.8));
    return project(centre.add(across).add(vec3(0, positionGeometry.y.mul(scale).mul(0.52), 0)));
  })();
  return simulateWhileVisible(new Mesh(geometry, material), (passed) => Fn(() => {
    const state = wisps.element(instanceIndex);
    const eddy = worldNoise(state.xz.mul(0.02).add(u.uTime.mul(0.05))).sub(0.5);
    const moved = state.xz.add(vec2(eddy.mul(1.6).add(2), eddy.mul(-1.2).add(0.55)).mul(passed));
    const rel = wrapAround(moved, u.uCamPos.xz, vec2(u.uWrapRadius.mul(2))).toVar();
    const reach = length(rel).toVar();
    const fade = smoothstep(42, 125, reach).mul(smoothstep(u.uWrapRadius.mul(0.62), u.uWrapRadius.mul(0.98), reach).oneMinus());
    state.assign(vec4(u.uCamPos.x.add(rel.x), state.y, u.uCamPos.z.add(rel.y), fade));
  })().compute(count));
}

function particles(u) {
  const strength = varyingProperty('float', 'vParticleAlpha');
  const isSpray = u.uMode.greaterThan(1.5);
  const isFirefly = u.uMode.greaterThan(0.5).and(u.uMode.lessThan(1.5));
  const vertexNode = Fn(() => {
    const [seed, phase, t] = [attribute('aSeed', 'vec3'), attribute('aPhase', 'float'), u.uTime];
    const box = vec3(52, 16, 52);
    const spray = vec3(t.mul(-2.8), t.mul(-3.4), t.mul(1.1));
    const hover = vec3(sin(t.mul(0.35).add(phase)).mul(1.8), sin(t.mul(0.52).add(phase.mul(1.7))).mul(0.9), cos(t.mul(0.31).add(phase.mul(0.9))).mul(1.8));
    const dust = vec3(
      t.mul(0.55).add(sin(t.mul(0.25).add(phase)).mul(1.2)), sin(t.mul(0.38).add(phase.mul(1.3))).mul(0.7), t.mul(0.28).add(cos(t.mul(0.22).add(phase)).mul(1.2)),
    );
    const motion = select(isSpray, spray, select(isFirefly, hover, dust));
    const rel = wrapAround(seed.mul(box).add(motion), u.uCamPos, box).toVar();
    rel.y.assign(select(isFirefly, clamp(rel.y.mul(0.45).sub(2), -5.5, 4.5), rel.y.sub(1)));
    const seen = cameraViewMatrix.mul(vec4(u.uCamPos.add(rel), 1)).toVar();
    const reach = seen.z.negate().toVar();
    const pulse = select(isSpray, sin(t.mul(1.6).add(phase)).mul(0.45).add(0.55), select(
      isFirefly,
      smoothstep(0.15, 0.92, sin(t.mul(fract(phase).mul(1.2).add(1.1)).add(phase.mul(3.1)))),
      sin(t.mul(0.9).add(phase.mul(2.1))).mul(0.4).add(0.6),
    ));
    strength.assign(u.uOpacity.mul(pulse).mul(smoothstep(2, 7, reach)).mul(smoothstep(18, 30, reach).oneMinus()));
    const pixels = clamp(select(isSpray, 42, select(isFirefly, 34, 20)).mul(u.uPixelRatio).div(max(reach, 2.5)), 1.5, 11);
    const clip = cameraProjectionMatrix.mul(seen).toVar();
    return vec4(clip.xy.add(positionGeometry.xy.mul(pixels).mul(2).div(screenSize).mul(clip.w)), clip.zw);
  })();
  const fragmentNode = Fn(() => {
    strength.lessThan(0.004).discard();
    const fromMiddle = uv().sub(0.5);
    const d = dot(fromMiddle, fromMiddle).toVar();
    d.greaterThan(0.25).discard();
    const soft = select(isFirefly, exp(d.mul(-18)), smoothstep(0, 0.25, d).oneMinus());
    return vec4(u.uColor.mul(select(isFirefly, 1.4, 1)), soft.mul(strength));
  })();
  return { vertexNode, fragmentNode };
}

const rainStrength = varyingProperty('float', 'vRainAlpha');

function rain(u) {
  const fragmentNode = Fn(() => {
    rainStrength.lessThan(0.005).discard();
    return vec4(u.uRainColor, rainStrength);
  })();
  return { fragmentNode };
}

function dropStates(streaks) {
  const [positions, speeds] = [streaks.getAttribute('position'), streaks.getAttribute('aSpeed')];
  const states = new Float32Array(positions.count * 2);
  for (let drop = 0; drop < positions.count / 2; drop++) {
    states.set([positions.getX(drop * 2), positions.getY(drop * 2), positions.getZ(drop * 2), speeds.getX(drop * 2)], drop * 4);
  }
  return states;
}

export function fallingRain(streaks, material) {
  const u = material.uniforms;
  const states = dropStates(streaks);
  const drops = instancedArray(states, 'vec4');
  const drop = drops.toAttribute();
  const slant = vec3(-0.28, 0, 0.1).mul(u.uWind);
  material.vertexNode = Fn(() => {
    const isTip = positionGeometry.y.lessThan(0);
    const rel = drop.xyz.sub(u.uCamPos).add(vec3(0, 3, 0)).toVar();
    rel.addAssign(select(isTip, slant.sub(vec3(0, 1, 0)).mul(0.85), vec3(0)));
    const reach = length(rel.xz);
    rainStrength.assign(u.uOpacity.mul(smoothstep(1.2, 4.5, reach)).mul(smoothstep(15, 25, reach).oneMinus()).mul(select(isTip, 0.35, 1)));
    return project(u.uCamPos.add(rel));
  })();
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, -1, 0], 3));
  geometry.instanceCount = states.length / 4;
  return simulateWhileVisible(new LineSegments(geometry, material), (passed) => Fn(() => {
    const state = drops.element(instanceIndex);
    const swirl = vec2(worldNoise(state.xz.mul(0.15).add(u.uTime)), worldNoise(state.zx.mul(0.15).sub(u.uTime))).sub(0.5).mul(u.uWind).mul(6);
    const velocity = slant.sub(vec3(0, 1, 0)).mul(state.w).add(vec3(swirl.x, 0, swirl.y));
    state.assign(vec4(u.uCamPos.add(wrapAround(state.xyz.add(velocity.mul(passed)), u.uCamPos, vec3(50, 26, 50))), state.w));
  })().compute(states.length / 4));
}

function birds(u) {
  const fade = varyingProperty('float', 'vBirdFade');
  const vertexNode = Fn(() => {
    const orbit = attribute('aOrbit', 'vec4');
    const [radius, height, speed, phase, t] = [orbit.x, orbit.y, orbit.z, orbit.w, u.uTime];
    const angle = t.mul(speed).add(phase).toVar();
    const drift = wrapAround(vec2(phase.mul(73), phase.mul(41)), u.uCamPos.xz, vec2(460));
    const centre = vec3(
      u.uCamPos.x.add(drift.x).add(cos(angle).mul(radius)), height.add(sin(t.mul(0.25).add(phase)).mul(3.5)), u.uCamPos.z.add(drift.y).add(sin(angle).mul(radius)),
    ).toVar();
    const ahead = vec2(sin(angle).negate(), cos(angle)).mul(sign(speed)).toVar();
    const glide = smoothstep(0.1, 0.8, sin(t.mul(0.45).add(phase.mul(2.3))));
    const flap = sin(t.mul(fract(phase).mul(1.4).add(4.6)).add(phase.mul(7))).mul(glide.mul(0.55).add(0.28));
    const p = positionGeometry;
    const lift = p.y.add(abs(p.x).mul(flap)).add(p.x.mul(0.18).mul(sign(speed)));
    fade.assign(smoothstep(190, 290, length(centre.xz.sub(u.uCamPos.xz))).oneMinus());
    return project(centre.add(vec3(ahead.y, 0, ahead.x.negate()).mul(p.x)).add(vec3(0, lift, 0)).add(vec3(ahead.x, 0, ahead.y).mul(p.z)));
  })();
  const fragmentNode = Fn(() => {
    const alpha = u.uOpacity.mul(fade).toVar();
    alpha.lessThan(0.01).discard();
    return vec4(u.uColor, alpha);
  })();
  return { vertexNode, fragmentNode };
}

function splashes(u, { lifetime }) {
  const strength = varyingProperty('float', 'vSplashAlpha');
  const positionNode = Fn(() => {
    const age = clamp(u.time.sub(attribute('birth', 'float')).div(lifetime), 0, 1).toVar();
    const p = positionGeometry;
    const width = age.mul(0.14).add(0.018);
    strength.assign(age.oneMinus().mul(0.48).mul(p.y.mul(0.75).oneMinus()));
    return positionLocal.sub(p).add(p.mul(vec3(width, age.mul(age.oneMinus()).mul(0.28).add(0.012), width)));
  })();
  return { positionNode, fragmentNode: vec4(0.66, 0.79, 0.93, strength) };
}

const looks = { clouds, mist, particles, rain, birds, splashes };

export function airMaterial(kind, { vertexShader, fragmentShader, uniforms, ...settings }, extra) {
  const material = new NodeMaterial();
  material.setValues({ ...settings, fog: false });
  material.uniforms = Object.fromEntries(Object.entries(uniforms).map(([name, { value }]) => [name, uniform(value)]));
  return Object.assign(material, looks[kind](material.uniforms, extra));
}

export function spritePoints(points, material) {
  const geometry = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 1));
  for (const name of ['aSeed', 'aPhase']) {
    const { array, itemSize } = points.getAttribute(name);
    geometry.setAttribute(name, new InstancedBufferAttribute(array, itemSize));
  }
  geometry.instanceCount = points.getAttribute('aPhase').count;
  return new Mesh(geometry, material);
}
