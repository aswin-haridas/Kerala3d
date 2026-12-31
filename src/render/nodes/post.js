import { Color, FloatType, HalfFloatType, Matrix4, NoColorSpace, RenderPipeline, SRGBColorSpace, Vector2, Vector3, WebGPUCoordinateSystem, ACESFilmicToneMapping } from 'three/webgpu';
import {
  abs, Break, clamp, cos, cross, dot, exp, float, floor, Fn, fract, If, int, ivec2, length, Loop, max, min, mix, normalize, pass, reflect, renderOutput, rtt, screenCoordinate, select, sin,
  smoothstep, textureSize, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { bloom as bloomNode } from 'three/addons/tsl/display/BloomNode.js';
import { worldNoise } from './surface.js';
import { simulate } from './simulate.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';

const OCCLUSION_SAMPLES = 8;
const OCCLUSION_RADIUS = 1.1;
const MARCH_STEPS = 22;
const REFINE_STEPS = 4;
const SHAFT_SAMPLES = 8;
const MIST_STEPS = 10;
const MIST_REACH = 420;
const MIST_HEIGHT = 9;
const MIST_DENSITY = 0.011;
const BLOOM_SCALE = 0.125;
const BLOOM_RADIUS = 0.38;
const BLOOM_THRESHOLD = 1.15;
const WEBGL_BLOOM_GAIN = 3;

const grainAt = (spot) => fract(fract(dot(spot, vec2(0.06711056, 0.00583715))).mul(52.9829189));
const brightness = (color) => dot(color, vec3(0.299, 0.587, 0.114));
const onScreen = (at) => min(min(at.x, at.y), min(at.x.oneMinus(), at.y.oneMinus())).greaterThan(0);

function createView(depth) {
  const lens = {
    scale: uniform(new Vector2()),
    range: uniform(new Vector2()),
    clip: uniform(new Vector2(1, 0)),
    up: uniform(new Vector3(0, 1, 0)),
    aspect: uniform(1),
    world: uniform(new Matrix4()),
  };
  const zAt = (at) => {
    const size = vec2(textureSize(depth));
    const pixel = clamp(floor(at.mul(size)), vec2(0), size.sub(1));
    const clipZ = depth.load(ivec2(pixel)).r.mul(lens.clip.x).add(lens.clip.y);
    return lens.range.x.negate().div(clipZ.add(lens.range.y));
  };
  const rayAt = (at) => vec3(at.x.mul(2).sub(1), at.y.mul(2).oneMinus(), 1).div(vec3(lens.scale, 1));
  const spotAt = (at) => {
    const size = vec2(textureSize(depth)).toVar();
    const pixel = clamp(floor(at.mul(size)), vec2(0), size.sub(1)).toVar();
    const middle = pixel.add(0.5).div(size);
    const clipZ = depth.load(ivec2(pixel)).r.mul(lens.clip.x).add(lens.clip.y);
    const z = lens.range.x.negate().div(clipZ.add(lens.range.y)).toVar();
    return vec3(rayAt(middle).xy.mul(z.negate()), z);
  };
  const normalAt = (at, spot) => {
    const pixel = vec2(2).div(vec2(textureSize(depth))).toVar();
    const nearestStep = (stride) => {
      const ahead = spotAt(at.add(stride)).sub(spot).toVar();
      const behind = spot.sub(spotAt(at.sub(stride))).toVar();
      return select(abs(ahead.z).lessThan(abs(behind.z)), ahead, behind);
    };
    return normalize(cross(nearestStep(vec2(pixel.x, 0)), nearestStep(vec2(0, pixel.y.negate()))));
  };
  const screenAt = (spot) => spot.xy.mul(lens.scale).div(spot.z.negate()).mul(vec2(0.5, -0.5)).add(0.5);
  return { lens, zAt, rayAt, spotAt, normalAt, screenAt };
}

const occlusionLook = ({ lens, spotAt, normalAt }) => Fn(() => {
  const at = uv();
  const spot = spotAt(at).toVar();
  const reach = spot.z.negate().toVar();
  const light = float(1).toVar();
  If(reach.lessThanEqual(140), () => {
    const normal = normalAt(at, spot).toVar();
    const spin = grainAt(screenCoordinate.xy).mul(6.2831853).toVar();
    const radius = max(OCCLUSION_RADIUS, reach.mul(0.025)).toVar();
    const span = min(lens.scale.mul(radius).mul(0.5).div(reach), vec2(0.16)).toVar();
    const occluded = float(0).toVar();
    Loop(OCCLUSION_SAMPLES, ({ i }) => {
      const along = float(i).add(0.5).div(OCCLUSION_SAMPLES);
      const angle = spin.add(float(i).mul(2.3999632)).toVar();
      const tap = clamp(at.add(vec2(cos(angle), sin(angle)).mul(along.sqrt()).mul(span)), 0.001, 0.999);
      const offset = spotAt(tap).sub(spot).toVar();
      const squared = dot(offset, offset).toVar();
      const facing = max(0, dot(offset, normal).sub(0.012).sub(reach.mul(0.0016)));
      occluded.addAssign(facing.div(squared.add(0.04)).mul(max(0, squared.div(radius.mul(radius)).oneMinus())));
    });
    light.assign(mix(clamp(occluded.mul(2.6 / OCCLUSION_SAMPLES).oneMinus(), 0.42, 1), 1, smoothstep(75, 140, reach)));
  });
  return vec4(vec3(light), 1);
})();

const glossyReflection = ({ zAt, rayAt, screenAt }, scene, look, { at, color, gloss, normal, skyShare, z }) => {
  const origin = rayAt(at).mul(vec3(1, 1, -1)).mul(z.negate()).toVar();
  const incoming = normalize(origin).toVar();
  const ray = reflect(incoming, normal).toVar();
  const reach = float(0.25).toVar();
  const before = float(0).toVar();
  const hit = float(0).toVar();
  Loop(MARCH_STEPS, () => {
    const spot = origin.add(ray.mul(reach)).toVar();
    const tap = screenAt(spot).toVar();
    If(spot.z.greaterThan(-0.1).or(onScreen(tap).not()), () => { Break(); });
    const behind = zAt(tap).sub(spot.z).toVar();
    If(behind.greaterThan(0.02).and(behind.lessThan(reach.sub(before).mul(1.5).add(0.3))), () => {
      hit.assign(1);
      Break();
    });
    before.assign(reach);
    reach.mulAssign(1.32);
  });
  const fresnel = clamp(dot(incoming.negate(), normal), 0, 1).oneMinus().pow(5).mul(0.91).add(0.09).toVar();
  const skyAt = screenAt(ray).toVar();
  const skySeen = ray.z.lessThan(-0.01).and(onScreen(skyAt)).and(zAt(clamp(skyAt, 0, 1)).lessThan(-900));
  const sky = select(skySeen, min(scene.sample(clamp(skyAt, 0, 1)).level(0).rgb, vec3(4)), look.uHazeColor);
  color.assign(mix(color, sky, fresnel.mul(gloss).mul(skyShare)));
  If(hit.greaterThan(0.5), () => {
    Loop(REFINE_STEPS, () => {
      const middle = before.add(reach).mul(0.5).toVar();
      const spot = origin.add(ray.mul(middle)).toVar();
      If(zAt(screenAt(spot)).greaterThan(spot.z), () => { reach.assign(middle); }).Else(() => { before.assign(middle); });
    });
    const found = screenAt(origin.add(ray.mul(reach))).toVar();
    const smear = gloss.oneMinus().mul(0.05).mul(reach).div(reach.sub(z)).toVar();
    const mirrored = vec3(0).toVar();
    Loop({ start: int(-2), end: int(2), condition: '<=' }, ({ i }) => {
      mirrored.addAssign(min(scene.sample(clamp(found.add(vec2(0, float(i).mul(smear).mul(0.5))), 0.001, 0.999)).level(0).rgb, vec3(4)));
    });
    const border = smoothstep(vec2(0), vec2(0.08), found).mul(smoothstep(vec2(0), vec2(0.08), found.oneMinus())).toVar();
    color.assign(mix(color, mirrored.div(5), fresnel.mul(gloss).mul(border.x).mul(border.y)));
  });
};

const softOcclusion = ({ zAt }, occlusion, { at, z }) => {
  const sharpness = float(8).div(max(z.mul(0.08).oneMinus(), 0.001)).toVar();
  const stride = vec2(1.25).div(vec2(textureSize(occlusion))).toVar();
  const total = occlusion.sample(at).level(0).r.toVar();
  const weights = float(1).toVar();
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const tap = at.add(stride.mul(vec2(x, y))).toVar();
    const weight = exp(abs(zAt(tap).sub(z)).negate().mul(sharpness)).toVar();
    total.addAssign(occlusion.sample(tap).level(0).r.mul(weight));
    weights.addAssign(weight);
  }
  return total.div(weights);
};

const lightShafts = ({ zAt }, look, { at, sunAt, sunDistance, horizon }) => {
  const toSun = sunAt.sub(at).toVar();
  const far = max(length(toSun), 1e-4).toVar();
  const stride = toSun.div(far).mul(min(far.mul(0.74), 0.65).div(SHAFT_SAMPLES)).toVar();
  const tap = at.add(stride.mul(grainAt(screenCoordinate.xy))).toVar();
  const shafts = float(0).toVar();
  const decay = float(1).toVar();
  Loop(SHAFT_SAMPLES, () => {
    const reach = max(0, zAt(clamp(tap, 0.001, 0.999)).negate());
    shafts.addAssign(smoothstep(160, 920, reach).mul(decay).mul(select(onScreen(tap), 1, 0)));
    decay.mulAssign(0.86);
    tap.addAssign(stride);
  });
  const falloff = exp(sunDistance.mul(-2.2)).mul(horizon.mul(0.28).add(0.72));
  return look.uSunColor.mul(shafts.div(SHAFT_SAMPLES)).mul(falloff).mul(0.12).mul(look.uVolumetric);
};

const groundMist = ({ lens, rayAt }, look, { at, z, color, sunDistance }) => {
  const heading = lens.world.mul(vec4(rayAt(at).xy, -1, 0)).xyz.toVar();
  const eye = lens.world.element(3).xyz;
  const reach = min(z.negate(), MIST_REACH).toVar();
  const jitter = grainAt(screenCoordinate.xy).toVar();
  const clear = float(1).toVar();
  const before = float(0).toVar();
  Loop(MIST_STEPS, ({ i }) => {
    const next = float(i).add(jitter).div(MIST_STEPS).pow(2).mul(reach).toVar();
    const spot = eye.add(heading.mul(next)).toVar();
    const banks = smoothstep(0.2, 0.8, worldNoise(spot.xz.mul(0.021).add(vec2(look.uTime.mul(0.05), look.uTime.mul(0.02))))).mul(1.1).add(0.35);
    const thinning = exp(max(spot.y.sub(look.uMistFloor), 0).div(-MIST_HEIGHT));
    clear.mulAssign(exp(banks.mul(thinning).mul(next.sub(before)).mul(look.uMist).mul(-MIST_DENSITY)));
    before.assign(next);
  });
  const lit = mix(look.uHazeColor, look.uSunColor, exp(sunDistance.mul(-2.6)).mul(look.uSunStrength).mul(0.5));
  color.assign(mix(lit, color, clear));
};

const compositeLook = (view, scene, occlusion, look) => Fn(() => {
  const at = uv();
  const rendered = scene.sample(at).level(0).toVar();
  const color = max(rendered.rgb, vec3(0)).toVar();
  If(look.uStrength.greaterThan(0.001), () => {
    const z = view.zAt(at).toVar();
    const isGlass = rendered.a.greaterThan(1.5).toVar();
    const gloss = select(isGlass, 1, clamp(rendered.a.oneMinus(), 0, 1)).mul(look.uStrength).toVar();
    If(gloss.greaterThan(0.02), () => {
      const normal = view.lens.up.toVar();
      If(isGlass, () => { normal.assign(view.normalAt(at, view.spotAt(at).toVar())); });
      const skyShare = select(isGlass, 0, 0.7);
      glossyReflection(view, scene, look, { at, color, gloss, normal, skyShare, z });
    });
    color.mulAssign(mix(1, softOcclusion(view, occlusion, { at, z }), look.uStrength));

    const sunAt = vec2(look.uSunScreen.x, look.uSunScreen.y.oneMinus()).toVar();
    const sunDistance = length(at.sub(sunAt).mul(vec2(view.lens.aspect, 1))).toVar();
    const halo = exp(sunDistance.mul(-3.8)).mul(0.22).add(exp(sunDistance.mul(-16)).mul(0.14));
    color.addAssign(look.uSunColor.mul(halo).mul(look.uSunStrength).mul(look.uStrength));

    If(look.uMist.greaterThan(0.003), () => { groundMist(view, look, { at, z, color, sunDistance }); });

    const horizon = exp(abs(at.y.sub(0.5)).mul(-4.8)).toVar();
    const reach = max(0, z.negate()).toVar();
    const skyBand = smoothstep(1400, 2600, reach).mul(horizon).mul(0.12);
    const scatter = smoothstep(70, 560, reach).mul(horizon.mul(0.86).add(0.14)).add(skyBand).mul(look.uHazeStrength).mul(look.uStrength);
    color.addAssign(mix(look.uHazeColor, look.uSunColor, clamp(exp(sunDistance.mul(-1.9)).mul(0.34), 0, 0.38)).mul(scatter));
    If(look.uVolumetric.greaterThan(0.005), () => {
      color.addAssign(lightShafts(view, look, { at, sunAt, sunDistance, horizon }).mul(look.uStrength));
    });

    color.mulAssign(mix(vec3(1), look.uBalance, look.uStrength));
    const lush = max(0, color.g.sub(max(color.r, color.b))).mul(look.uStrength).toVar();
    color.addAssign(vec3(0.16, -0.24, 0.1).mul(lush));
    color.assign(max(color.div(0.18), vec3(1e-4)).pow(vec3(mix(1, look.uContrast, look.uStrength))).mul(0.18));
    const edge = at.sub(0.5);
    color.mulAssign(dot(edge, edge).mul(0.26).mul(look.uStrength).oneMinus());
  });
  return vec4(color, 1);
})();

const detailLook = (picture, look) => Fn(() => {
  const at = uv();
  const pixel = vec2(1).div(vec2(textureSize(picture))).toVar();
  const seen = (spot) => clamp(picture.sample(spot).level(0).rgb, 0, 1);
  const middle = picture.sample(at).level(0).toVar();
  const color = clamp(middle.rgb, 0, 1).toVar();
  const up = at.y.oneMinus().toVar();
  const roadside = smoothstep(0.12, 0.38, abs(at.x.sub(0.5)));
  const underfoot = smoothstep(0, 0.16, up).oneMinus();
  const blur = clamp(look.uMotionBlur, 0, 1).mul(smoothstep(0.1, 0.55, up).oneMinus()).mul(max(roadside, underfoot)).toVar();
  If(blur.greaterThan(0.005), () => {
    const radial = at.sub(0.5).mul(blur.mul(0.034)).toVar();
    const total = float(1).toVar();
    for (let tap = 1; tap <= 6; tap++) {
      const weight = 1 - (tap / 6) * 0.55;
      color.addAssign(seen(clamp(at.sub(radial.mul(tap / 6)), 0.001, 0.999)).mul(weight));
      total.addAssign(weight);
    }
    color.divAssign(total);
  });
  const lens = at.sub(0.5).toVar();
  const fringe = lens.mul(dot(lens, lens)).mul(0.003).mul(look.uStrength).toVar();
  color.r.addAssign(picture.sample(at.sub(fringe)).level(0).r.sub(middle.r));
  color.b.addAssign(picture.sample(at.add(fringe)).level(0).b.sub(middle.b));
  color.assign(clamp(color, 0, 1));
  const light = brightness(color).toVar();
  const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => brightness(picture.sample(at.add(pixel.mul(vec2(x, y)))).level(0).rgb));
  const beside = around.reduce((sum, value) => sum.add(value)).mul(0.25);
  const midtone = abs(light.mul(2).sub(1)).pow(3).oneMinus();
  const fine = clamp(light.sub(beside), -0.06, 0.06).mul(blur.mul(0.65).oneMinus());
  const rich = light.add(fine.mul(midtone.mul(0.2).add(0.45)));
  const crisp = clamp(color.mul(clamp(rich.div(max(light, 0.02)), 0.78, 1.25)), 0, 1).toVar();
  const crispLight = brightness(crisp).toVar();
  const shade = clamp(crispLight.oneMinus(), 0, 1).toVar();
  const grainWeight = shade.mul(shade.mul(0.6).add(0.4)).mul(smoothstep(0.55, 0.95, crispLight).oneMinus());
  const seed = screenCoordinate.xy.add(vec2(fract(look.uTime.mul(5.71)).mul(113), fract(look.uTime.mul(9.17)).mul(179)));
  return vec4(clamp(crisp.add(grainAt(seed).sub(0.5).mul(0.044).mul(grainWeight)), 0, 1), 1);
})();

const createLook = () => ({
  uSunScreen: uniform(new Vector2(0.5, 0.7)),
  uSunColor: uniform(new Color(0xfff5dc)),
  uSunStrength: uniform(0),
  uVolumetric: uniform(0),
  uHazeColor: uniform(new Color(0xb7d4e2)),
  uHazeStrength: uniform(0.06),
  uContrast: uniform(1),
  uStrength: uniform(1),
  uBalance: uniform(new Vector3(1, 1, 1)),
  uTime: uniform(0),
  uWetness: uniform(0),
  uMotionBlur: uniform(0),
  uMist: uniform(0),
  uMistFloor: uniform(0),
});

function skipWhenOff(node, isOn) {
  const update = node.updateBefore.bind(node);
  node.updateBefore = (frame) => (isOn() ? update(frame) : undefined);
}

export function createPipeline(renderer, scene, camera) {
  const look = createLook();
  const bloom = { strength: 0 };
  const scenePass = pass(scene, camera, { samples: 0 });
  scenePass.renderTarget.depthTexture.type = FloatType;
  const picture = scenePass.getTextureNode();
  const depth = scenePass.getTextureNode('depth');
  const view = createView(depth);
  const linear = { type: HalfFloatType, depthBuffer: false, colorSpace: NoColorSpace };

  const occlusion = rtt(occlusionLook(view), null, null, { depthBuffer: false, resolutionScale: 0.5 });
  const composite = rtt(compositeLook(view, picture, occlusion, look), null, null, linear);
  const glow = bloomNode(composite, 0, BLOOM_RADIUS, BLOOM_THRESHOLD);
  glow.setResolutionScale(BLOOM_SCALE);
  skipWhenOff(occlusion, () => look.uStrength.value > 0.001);
  skipWhenOff(glow, () => bloom.strength > 0.001);
  const developed = rtt(renderOutput(composite.add(glow), ACESFilmicToneMapping, SRGBColorSpace), null, null, linear);
  const smoothed = rtt(fxaa(developed), null, null, linear);
  const pipeline = new RenderPipeline(renderer, detailLook(smoothed, look));
  pipeline.outputColorTransform = false;

  const { lens } = view;
  if (renderer.coordinateSystem !== WebGPUCoordinateSystem) lens.clip.value.set(2, -1);
  const size = new Vector2();
  const resize = () => {
    renderer.getDrawingBufferSize(size);
    lens.aspect.value = size.x / size.y;
  };
  resize();

  return {
    look,
    bloom,
    resize,
    prepare: (object = scene) => renderer.compileAsync(object, camera, scene),
    render() {
      const { elements } = camera.projectionMatrix;
      lens.scale.value.set(elements[0], elements[5]);
      lens.range.value.set(elements[14], elements[10]);
      lens.world.value.copy(camera.matrixWorld);
      lens.up.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      simulate(renderer);
      glow.strength.value = bloom.strength > 0.001 ? bloom.strength * WEBGL_BLOOM_GAIN : 0;
      glow.threshold.value = Math.max(BLOOM_THRESHOLD, 0.85 / renderer.toneMappingExposure);
      pipeline.render();
    },
    dispose() {
      [scenePass, occlusion, composite, glow, developed, smoothed, pipeline].forEach((stage) => stage.dispose());
    },
  };
}
