import { Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, cos, diffuseColor, dot, fract, Fn, length, max, mix, normalize, output, positionWorld, reflector, screenUV, sin, smoothstep, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { dress, live, worldNoise } from './surface.js';

const WATER_GLOSS = 0.9;

const REFLECTION_SCALE = 0.25;

const swell = (now) => {
  const p = positionWorld.xz;
  return {
    first: sin(p.x.mul(0.085).add(p.y.mul(0.04)).add(now.mul(1.25))),
    second: sin(p.y.mul(0.11).sub(p.x.mul(0.055)).add(now.mul(0.9))),
    third: cos(p.x.mul(0.21).add(p.y.mul(0.17)).sub(now.mul(1.45))),
  };
};

/** Foam rolling in over the shallows, matching SURF in zones/water.js. */
function paintSurf(now, ripple) {
  const depth = varying(attribute('depth', 'float'));
  const swash = positionWorld.xz.mod(1024).toVar();
  const ragged = worldNoise(swash.mul(0.09)).mul(0.8).add(worldNoise(swash.mul(0.6)).mul(0.35)).toVar();
  const roller = fract(depth.mul(0.45).add(ragged.mul(0.6)).add(now.mul(0.09))).toVar();
  const crest = smoothstep(0.72, 0.97, roller).mul(smoothstep(0.97, 1, roller).oneMinus()).mul(smoothstep(0.9, 2.6, depth).oneMinus());
  const lace = smoothstep(0.05, 0.22, depth.add(ragged.sub(0.6).mul(0.18))).oneMinus();
  const foam = clamp(max(crest, lace).mul(worldNoise(swash.mul(2.3).add(now.mul(0.15))).mul(0.75).add(0.45)), 0, 1).toVar();
  const water = mix(vec3(0.1, 0.3, 0.29), vec3(0.018, 0.1, 0.14), smoothstep(0.3, 6, depth)).mul(ripple.mul(0.15).add(0.85));
  diffuseColor.assign(vec4(mix(water, vec3(0.9), foam), max(foam, smoothstep(0, 1.6, depth).mul(0.55).add(smoothstep(1, 5, depth).mul(0.45)))));
}

export const waterMaterial = (material, { time, shore }) => dress(material, {
  key: `water:${shore}`,
  slots: shore ? {} : { outputNode: vec4(output.rgb, 1 - WATER_GLOSS) },
  paint() {
    const [{ x, y }, now] = [positionWorld.xz, live(time)];
    const bent = (along, slow) => sin(along.mul(slow));
    const swells = sin(x.mul(0.085).add(y.mul(0.04)).add(now.mul(0.6)).add(bent(y, 0.021).mul(2))).add(sin(y.mul(0.11).sub(x.mul(0.055)).add(now.mul(0.5)).add(bent(x, 0.017).mul(2))));
    const chop = sin(x.mul(0.37).add(y.mul(0.21)).add(now.mul(1.3)).add(bent(y, 0.13).mul(1.7))).add(sin(y.mul(0.53).sub(x.mul(0.29)).add(now.mul(1.6)).add(bent(x, 0.11).mul(1.7))));
    const ripple = swells.mul(0.16).add(chop.mul(0.2)).toVar();
    if (shore) {
      paintSurf(live(time), ripple);
      return;
    }
    diffuseColor.rgb.assign(mix(diffuseColor.rgb.mul(0.88), vec3(0.22, 0.44, 0.46), ripple.mul(0.5).add(0.5)));
  },
});

function mirrorLook(mirror, { time, range, highest }) {
  return Fn(() => {
    cameraPosition.y.greaterThan(highest).or(cameraPosition.y.lessThan(positionWorld.y.add(0.05))).discard();
    const reach = length(positionWorld.xz.sub(cameraPosition.xz)).toVar();
    const nearness = smoothstep(460, range, reach).oneMinus().toVar();
    nearness.lessThanEqual(0.001).discard();
    const lowness = smoothstep(92, highest, cameraPosition.y).oneMinus();
    const { first, second, third } = swell(live(time));
    const ripple = vec2(first.add(third.mul(0.45)), second.sub(third.mul(0.45))).toVar();
    const wobble = ripple.mul(mix(1, 0.35, smoothstep(60, 350, reach))).mul(0.0045);
    mirror.uvNode = clamp(screenUV.flipX().add(wobble), 0.002, 0.998);
    const seen = clamp(mirror.rgb, 0, 2.2).toVar();
    const tint = vec3(0.211, 0.381, 0.392).div(0.392);
    const toCamera = normalize(cameraPosition.sub(positionWorld));
    const facing = clamp(dot(normalize(vec3(ripple.x.mul(0.045), 1, ripple.y.mul(0.045))), toCamera), 0, 1);
    const fresnel = max(facing.oneMinus(), 0).pow(4).mul(0.92).add(0.08);
    return vec4(mix(seen, seen.mul(tint), 0.35), clamp(fresnel.mul(0.62).add(0.14).mul(nearness).mul(lowness), 0, 0.78));
  })();
}

function onlyRenderWhenSeen(base, { isInReach, hiddenLayer, whileReflecting }) {
  const render = base.updateBefore.bind(base);
  const createCamera = base.getVirtualCamera.bind(base);
  base.getVirtualCamera = (camera) => {
    const mirrored = createCamera(camera);
    mirrored.layers.disable(hiddenLayer);
    return mirrored;
  };
  let sun = null;
  let activeFrame = null;
  const draw = () => render(activeFrame);
  base.updateBefore = (frame) => {
    if (!isInReach(frame.camera)) return;
    if (!sun || !sun.parent) sun = frame.scene.getObjectByProperty('isDirectionalLight', true);
    const keptUpdating = sun.shadow.autoUpdate;
    sun.shadow.autoUpdate = false;
    activeFrame = frame;
    try {
      whileReflecting(draw);
    } finally {
      activeFrame = null;
      sun.shadow.autoUpdate = keptUpdating;
    }
  };
}

export function riverMirror(geometry, settings) {
  const target = new Mesh(geometry);
  const mirror = reflector({ target, resolutionScale: REFLECTION_SCALE, bounces: false });
  onlyRenderWhenSeen(mirror.reflector, settings);
  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  material.fragmentNode = mirrorLook(mirror, settings);
  target.material = material;
  return target;
}
