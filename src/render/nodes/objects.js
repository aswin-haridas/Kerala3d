import { Color, DirectionalLight, PhysicalLightingModel } from 'three/webgpu';
import {
  abs, attribute, clamp, cross, dFdx, dFdy, diffuseColor, dot, float, floor, Fn, fract, frontFacing, fwidth, int, ivec2, lightTargetDirection, mat3, materialOpacity, max, min, mix,
  modelWorldMatrix, mod, normalGeometry, normalLocal, normalViewGeometry, output, positionGeometry, positionLocal, positionView, positionViewDirection, referenceAttribute, renderGroup, select,
  sin, smoothstep, step, textureLoad, transformNormal, uniform, varying, varyingProperty, vec2, vec3, vec4, vertexIndex,
} from 'three/tsl';
import { away, dress, live, worldNoise } from './surface.js';
import { blowFrom, windAt } from './wind.js';

const rgb = diffuseColor.rgb;
const instanceMatrix = () => referenceAttribute('instanceMatrix', 'mat4');
const isInstanced = ({ object }) => object.isInstancedMesh === true;
const leafExposure = varyingProperty('float', 'vLeafExposure');

function sunOf(builder) {
  const sun = builder.lightsNode.getLights().find((light) => light instanceof DirectionalLight);
  const color = new Color();
  return sun && {
    color: uniform(color).setGroup(renderGroup).onRenderUpdate(() => color.copy(sun.color).multiplyScalar(sun.intensity)),
    direction: lightTargetDirection(sun),
  };
}

class LeafLighting extends PhysicalLightingModel {
  constructor(translucency, matte) {
    super();
    this.translucency = translucency;
    this.matte = matte;
  }

  indirect(builder) {
    super.indirect(builder);
    const { reflectedLight } = builder.context;
    const sun = sunOf(builder);
    if (sun) {
      const backLit = max(dot(positionViewDirection, sun.direction.negate()), 1e-4).pow(2.5);
      const underside = select(frontFacing, 0.05, 0.11);
      reflectedLight.directDiffuse.addAssign(rgb.mul(sun.color).mul(
        vec3(1.1, 1.12, 0.4).mul(backLit).mul(leafExposure).mul(this.translucency).add(vec3(0.95, 1.08, 0.62).mul(underside)),
      ));
    }
    if (!this.matte) return;
    reflectedLight.directSpecular.assign(vec3(0));
    reflectedLight.indirectSpecular.assign(vec3(0));
  }
}

const cardVisibility = () => {
  const facing = cross(dFdx(positionView), dFdy(positionView)).normalize();
  return smoothstep(0.12, 0.42, abs(dot(facing, positionViewDirection))).mul(materialOpacity);
};

export function swayingMaterial(material, { amount, mode, pivot: [px, py, pz], translucency, time, wind }) {
  const now = live(time);
  blowFrom({ time, wind });
  const isCards = mode === 'height';
  const swayed = Fn((builder) => {
    const p = positionGeometry;
    const matrix = isInstanced(builder) ? instanceMatrix() : null;
    const root = (matrix ?? modelWorldMatrix).element(3);
    const reach = isCards ? clamp(p.y.sub(py), 0, 12) : p.xz.sub(vec2(px, pz)).length();
    const lag = isCards ? p.y.mul(0.38) : reach.mul(0.65);
    const phase = root.x.mul(0.13).add(root.z.mul(0.19)).toVar();
    const gust = sin(now.mul(1.25).add(phase).add(lag));
    const flutter = sin(now.mul(3.1).add(phase.mul(1.7)).add(p.x.mul(1.4)).add(p.z.mul(1.1))).mul(0.22);
    const push = reach.mul(windAt(root.xz)).mul(amount).toVar();
    const across = gust.add(flutter).mul(push);
    const lift = sin(now.mul(1.9).add(phase).add(p.x.mul(0.8))).mul(push).mul(0.28);
    const offset = vec3(across, lift, across.mul(0.45));
    leafExposure.assign(clamp(reach.mul(0.28), 0.25, 1));
    return positionLocal.add(matrix ? mat3(matrix).mul(offset) : offset);
  })();
  return dress(material, {
    key: `sway:${mode}:${amount}:${py}:${translucency}`,
    slots: {
      positionNode: swayed,
      castShadowPositionNode: positionLocal,
      normalNode: normalViewGeometry,
      ...(isCards && { opacityNode: cardVisibility() }),
    },
    lighting: () => new LeafLighting(translucency, isCards),
  });
}

export const barkMaterial = (material) => dress(material, {
  key: 'bark',
  paint() {
    rgb.assign(rgb.mul(mix(vec3(0.58, 0.64, 0.48), vec3(1), smoothstep(0, 1.25, positionGeometry.y))));
  },
});

export const upNormalMaterial = (material) => dress(material, { key: 'up-normal', slots: { normalNode: normalViewGeometry } });

export const rubberMaterial = (material, grey) => dress(material, {
  key: 'rubber',
  paint() {
    rgb.assign(mix(vec3(grey), vec3(1), rgb));
  },
});

const GLASS_TAG = 2;
export const glassMaterial = (material) => dress(material, { key: 'glass', slots: { outputNode: vec4(output.rgb, GLASS_TAG) } });

const townHash = (p) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));

function townWindow(along, height, plaster, spotY) {
  const bay = along.div(2.5).toVar();
  const at = fract(bay).mul(2.5).toVar();
  const id = townHash(vec2(floor(bay), floor(spotY.div(3.2)))).toVar();
  const soft = fwidth(along).add(0.01).toVar();
  const opening = smoothstep(soft.oneMinus().sub(0.5), soft.add(0.5), at).mul(smoothstep(float(2).sub(soft), soft.add(2), at).oneMinus());
  const edges = max(max(step(at, 0.58), step(1.92, at)), max(step(height, 0.07), step(0.93, height)));
  const bar = fract(at.sub(0.58).div(0.447)).toVar();
  const pane = max(edges, step(min(bar, bar.oneMinus()).mul(0.447), 0.03));
  const clear = mix(vec3(0.035, 0.05, 0.06), vec3(0.16, 0.21, 0.24), height.mul(id.mul(0.6).add(0.4)));
  const glass = mix(clear, vec3(0.42, 0.37, 0.29), step(0.72, id).mul(0.6));
  const frame = select(id.greaterThan(0.4), vec3(0.23, 0.13, 0.07), vec3(0.55, 0.55, 0.5));
  const inside = mix(glass, frame, pane).mul(smoothstep(0.62, 1, height).mul(0.5).oneMinus());
  return mix(plaster, inside, mix(opening, 0.6, smoothstep(0.5, 1.6, soft)));
}

function townWall(height, plaster, blotch) {
  const damp = smoothstep(0, 1.1, height.add(blotch.sub(0.5).mul(0.7))).oneMinus();
  const stained = mix(plaster, plaster.mul(vec3(0.5, 0.55, 0.42)), damp.mul(0.8));
  const ledge = abs(fract(height.div(3.2).add(0.5)).sub(0.5)).mul(3.2);
  return stained.mul(smoothstep(0.05, fwidth(height).add(0.1), ledge).oneMinus().mul(step(1.6, height)).mul(0.22).oneMinus());
}

export const townMaterial = (material) => dress(material, {
  key: 'town',
  paint() {
    const part = attribute('part', 'vec2');
    const spot = positionGeometry;
    const along = dot(spot.xz, varying(vec2(normalGeometry.z.negate(), normalGeometry.x).add(1e-5).normalize())).toVar();
    const blotch = worldNoise(spot.xz.mul(0.35).add(spot.y.mul(0.5))).toVar();
    const closeness = smoothstep(25, 90, away).oneMinus();
    const grain = worldNoise(spot.xz.mul(9)).mul(0.6).add(worldNoise(spot.xz.mul(23)).mul(0.4)).sub(0.5);
    const road = rgb.mul(blotch.mul(0.35).add(1.1).add(grain.mul(0.5).mul(closeness)));
    const roof = rgb.mul(blotch.mul(0.4).add(0.72));
    const streak = worldNoise(vec2(along.mul(1.7), spot.y.mul(0.16)));
    const plaster = rgb.mul(blotch.mul(0.2).add(0.84)).mul(smoothstep(0.55, 0.9, streak).mul(0.24).oneMinus()).toVar();
    const wall = townWall(part.y, plaster, blotch).toVar();
    const pane = townWindow(along, part.y, plaster, spot.y).toVar();
    rgb.assign(select(part.x.lessThan(0.5), road, select(part.x.greaterThan(2.5), roof, select(part.x.lessThan(1.5), wall, pane))));
  },
});

export function simpleTreeMaterial(material, { swaying, time, leafyArea }) {
  const [now, area] = [live(time), live(leafyArea)];
  const placed = Fn(() => {
    const p = positionGeometry;
    const matrix = instanceMatrix();
    const root = matrix.element(3);
    const offset = vec3(0).toVar();
    if (swaying) {
      const phase = root.x.mul(0.13).add(root.z.mul(0.19)).toVar();
      const frond = p.xz.length().mul(0.09).mul(sin(now.mul(2.6).add(phase).add(p.x.mul(1.3)).add(p.z)));
      offset.x.assign(max(p.y, 0).div(7).pow(2).mul(0.22).mul(sin(now.mul(1.1).add(phase))));
      offset.y.assign(frond.mul(step(6, p.y)));
    }
    const shown = step(area.z, modelWorldMatrix.mul(root).xz.distance(area.xy));
    return matrix.mul(vec4(p.add(offset).mul(shown), 1)).xyz;
  })();
  return dress(material, { key: `simple-tree:${swaying}`, slots: { positionNode: placed } });
}

const unfoldNormal = Fn(([packed]) => {
  const whole = packed.add(32768);
  const e = vec2(floor(whole.div(256)), mod(whole, 256)).div(255).mul(2).sub(1).toVar();
  const n = vec3(e.x, abs(e.x).oneMinus().sub(abs(e.y)), e.y).toVar();
  const under = max(n.y.negate(), 0).toVar();
  return vec3(n.x.add(select(n.x.greaterThanEqual(0), under.negate(), under)), n.y, n.z.add(select(n.z.greaterThanEqual(0), under.negate(), under))).normalize();
});

export function posedMaterial(material, { poses, frames }) {
  const posed = Fn(() => {
    const stride = attribute('aStep', 'vec2');
    const walking = stride.y.greaterThan(0.5);
    const frame = select(walking, mod(stride.x, frames), float(frames)).toVar();
    const next = select(walking, mod(floor(frame).add(1), frames), floor(frame));
    const poseAt = (row) => vec4(textureLoad(poses, ivec2(int(vertexIndex), int(row)))).toVar();
    const [from, to, blend] = [poseAt(floor(frame)), poseAt(next), fract(frame).toVar()];
    const matrix = instanceMatrix();
    normalLocal.assign(transformNormal(mix(unfoldNormal(from.w), unfoldNormal(to.w), blend), matrix));
    return matrix.mul(vec4(mix(from.xyz, to.xyz, blend).div(10000), 1)).xyz;
  })();
  return dress(material, { key: `people:${frames}`, slots: { positionNode: posed } });
}
