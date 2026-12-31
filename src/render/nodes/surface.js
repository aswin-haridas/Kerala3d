import { EnvironmentNode, MeshLambertMaterial, MeshLambertNodeMaterial, MeshStandardMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { cross, dFdx, dFdy, dot, float, floor, Fn, fract, mix, positionView, property, renderGroup, uniform, vec2, vec3 } from 'three/tsl';

const liveNodes = new WeakMap();
export function live(holder) {
  if (!liveNodes.has(holder)) liveNodes.set(holder, uniform(holder.value).setGroup(renderGroup).onRenderUpdate(() => holder.value));
  return liveNodes.get(holder);
}
export const away = positionView.length();

export const worldHash = Fn(([p]) => {
  const q = fract(vec3(p.mod(1024).xyx).mul(0.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}).setLayout({ name: 'worldHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

export const worldNoise = Fn(([p]) => {
  const i = floor(p).toVar();
  const t = fract(p).toVar();
  const f = t.mul(t).mul(float(3).sub(t.mul(2))).toVar();
  return mix(
    mix(worldHash(i), worldHash(i.add(vec2(1, 0))), f.x),
    mix(worldHash(i.add(vec2(0, 1))), worldHash(i.add(vec2(1, 1))), f.x),
    f.y,
  );
}).setLayout({ name: 'worldNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

export function reliefNormal(base, height) {
  const across = dFdx(positionView).toVar();
  const upward = dFdy(positionView).toVar();
  const first = cross(upward, base).toVar();
  const second = cross(base, across).toVar();
  const area = dot(across, first).toVar();
  const slope = area.sign().mul(dFdx(height).mul(first).add(dFdy(height).mul(second)));
  return area.abs().mul(base).sub(slope).normalize();
}

export const surface = {
  relief: property('float', 'surfaceRelief'),
  roughness: property('float', 'surfaceRoughness'),
  gloss: property('float', 'surfaceGloss'),
  occlusion: property('float', 'surfaceOcclusion'),
  puddle: property('float', 'surfacePuddle'),
};

const dressable = (Base, Plain) => class extends Base {
  constructor(source, look) {
    super();
    for (const key in source) if (key !== 'type' && key !== 'uuid') this[key] = source[key];
    this.look = look;
    Object.assign(this, look.slots);
  }

  clone() {
    return new Plain().copy(this);
  }

  customProgramCacheKey() {
    return super.customProgramCacheKey() + this.look.key;
  }

  setupDiffuseColor(builder) {
    super.setupDiffuseColor(builder);
    this.look.paint?.(builder);
  }

  setupPositionView(builder) {
    return this.look.viewPosition ? this.look.viewPosition() : super.setupPositionView(builder);
  }

  setupLightingModel(builder) {
    return this.look.lighting ? this.look.lighting() : super.setupLightingModel(builder);
  }
};
const DressedStandard = dressable(MeshStandardNodeMaterial, MeshStandardMaterial);
export class SkyLitLambert extends MeshLambertNodeMaterial {
  setupEnvironment(builder) {
    const sky = builder.environmentNode;
    return sky ? new EnvironmentNode(sky) : null;
  }
}
const DressedLambert = dressable(SkyLitLambert, MeshLambertMaterial);

export function dress(material, look) {
  const Dressed = material.isMeshLambertMaterial ? DressedLambert : DressedStandard;
  return new Dressed(material, look);
}
