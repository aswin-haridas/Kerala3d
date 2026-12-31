import { Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  cameraPosition, clamp, cos, diffuseColor, dot, Fn, length, max, mix, normalize, output, positionWorld, reflector, screenUV, sin, smoothstep, vec2, vec3, vec4,
} from 'three/tsl';
import { dress, live } from './surface.js';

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

export const waterMaterial = (material, { time }) => dress(material, {
  key: 'water',
  slots: { outputNode: vec4(output.rgb, 1 - WATER_GLOSS) },
  paint() {
    const { first, second } = swell(live(time));
    const ripple = first.add(second).mul(0.5);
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
