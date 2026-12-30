import {
  abs, cameraPosition, clamp, cross, dFdx, dFdy, diffuseColor, dot, float, floor, Fn, fract, fwidth, If, materialNormal, materialRoughness, max, mix, normalize,
  normalView, normalWorldGeometry, output, positionView, positionWorld, property, smoothstep, step, texture, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { away, dress, live, reliefNormal, surface, worldHash, worldNoise } from './surface.js';

const CAVITY_BLUR = 3;
const CAVITY_DEPTH = 0.9;
const rgb = diffuseColor.rgb;
const tint = (value) => diffuseColor.rgb.assign(value);
const spot = positionWorld.xz;
const span = uv();

function createPhoto({ color, normal, depth, mean }) {
  const at = property('vec2', 'photoSpot');
  const blend = property('float', 'photoBlend');
  const height = property('float', 'photoHeight');
  const stepX = property('vec2', 'photoStepX');
  const stepY = property('vec2', 'photoStepY');
  const [colorMap, normalMap, depthMap] = [color, normal, depth].map((map) => texture(map));

  function sample(wanted) {
    const start = vec2(wanted).toVar();
    const farFade = smoothstep(28, 48, away).oneMinus().toVar();
    const startX = dFdx(start).toVar();
    const startY = dFdy(start).toVar();
    at.assign(start);
    height.assign(0.5);
    If(farFade.greaterThan(0.01), () => {
      const viewXZ = normalize(cameraPosition.sub(positionWorld)).xz;
      const first = depthMap.sample(start).grad(startX, startY).r;
      at.assign(start.add(viewXZ.mul(first.sub(0.5)).mul(farFade.mul(0.018))));
      height.assign(depthMap.sample(at).grad(startX, startY).r);
      const around = depthMap.sample(at).level(CAVITY_BLUR).r;
      surface.occlusion.assign(mix(1, clamp(height.sub(around).mul(CAVITY_DEPTH).add(1), 0.6, 1), farFade));
    });
    stepX.assign(dFdx(at));
    stepY.assign(dFdy(at));
    const near = colorMap.sample(at).grad(stepX, stepY).rgb.toVar();
    blend.assign(0);
    If(farFade.greaterThan(0.01), () => {
      blend.assign(smoothstep(0.42, 0.58, worldNoise(at.mul(0.55).add(17))).mul(farFade));
    });
    If(blend.greaterThan(0.02), () => {
      const shifted = colorMap.sample(at.yx.mul(0.73).add(0.37)).grad(stepX.yx.mul(0.73), stepY.yx.mul(0.73)).rgb;
      near.assign(mix(near, shifted, blend));
    });
    return near.div(vec3(...mean));
  }

  function bumped(base, strength) {
    const across = dFdx(positionView).toVar();
    const upward = dFdy(positionView).toVar();
    const bump = normalMap.sample(at).grad(stepX, stepY).xyz.mul(2).sub(1).toVar();
    bump.xy.mulAssign(strength.mul(blend.mul(0.75).oneMinus()));
    const first = cross(upward, base).toVar();
    const second = cross(base, across).toVar();
    const tangent = first.mul(stepX.x).add(second.mul(stepY.x)).toVar();
    const bitangent = first.mul(stepX.y).add(second.mul(stepY.y)).toVar();
    const size = max(dot(tangent, tangent), dot(bitangent, bitangent)).toVar();
    const scale = size.equal(0).select(0, size.max(1e-20).inverseSqrt());
    return normalize(tangent.mul(scale).mul(bump.x).add(bitangent.mul(scale).mul(bump.y)).add(base.mul(bump.z)));
  }

  return { sample, bumped, height };
}

export function createLand({ map, bounds, cell, columns, rows }) {
  const heights = texture(map);
  return (at) => heights.sample(vec2(at).sub(vec2(bounds.x0, bounds.z0)).div(cell).add(0.5).div(vec2(columns, rows))).level(0).r;
}

export function createCover({ map, bounds }) {
  const cover = texture(map);
  const width = bounds.x1 - bounds.x0;
  const depth = bounds.z1 - bounds.z0;
  const place = (at) => vec2(at.x.sub(bounds.x0).div(width), float(bounds.z1).sub(at.y).div(depth));
  return { near: (at) => cover.sample(place(at)).rgb, flat: (at) => cover.sample(place(at)).level(0).rgb };
}

function soilAt(at, photo) {
  const soil = mix(vec3(0.30, 0.175, 0.095), vec3(0.22, 0.155, 0.09), worldNoise(at.mul(0.25)));
  const mossy = smoothstep(0.42, 0.72, worldNoise(at.mul(0.6).add(9))).mul(0.55);
  return mix(soil, vec3(0.13, 0.165, 0.045), mossy).mul(photo.sample(at.div(2)));
}
const clumpsAt = (at) => worldNoise(at.mul(1.7)).mul(0.36).add(worldNoise(at.mul(7)).mul(0.24)).add(worldNoise(at.mul(23)).mul(0.2)).add(0.62);
const groundRelief = () => worldNoise(spot.mul(5)).mul(0.03).add(worldNoise(spot.mul(19)).mul(0.012)).add(worldNoise(spot.mul(52)).mul(0.005));

const looks = {
  weathered({ photo, land }, amount, soilHeight, metres) {
    const facing = abs(normalize(normalWorldGeometry)).toVar();
    const across = facing.x.greaterThan(facing.z).select(positionWorld.z, positionWorld.x).toVar();
    const skin = facing.y.greaterThan(0.7).select(spot, vec2(across, positionWorld.y)).toVar();
    const streaks = worldNoise(vec2(across.mul(2.2), positionWorld.y.mul(0.28)));
    const blotches = worldNoise(vec2(across.mul(0.6), positionWorld.y.mul(0.9).add(7))).toVar();
    const grain = worldNoise(skin.mul(14)).toVar();
    const peel = smoothstep(0.70, 0.74, worldNoise(skin.mul(1.1).add(40)).mul(0.8).add(worldNoise(skin.mul(6)).mul(0.2))).mul(amount).toVar();
    const hairline = smoothstep(0, 0.018, abs(worldNoise(skin.mul(0.9).add(grain.mul(0.08))).sub(0.5))).oneMinus().mul(smoothstep(0.62, 0.7, blotches)).toVar();
    const damp = smoothstep(0, soilHeight, positionWorld.y.sub(land(spot)).add(blotches.mul(0.5))).oneMinus();
    const grime = clamp(smoothstep(0.52, 0.95, streaks.mul(0.6).add(blotches.mul(0.5))).add(damp.mul(0.7)), 0, 1).mul(amount);
    tint(rgb.mul(0.86));
    tint(mix(rgb, rgb.mul(vec3(0.36, 0.37, 0.30)), grime));
    tint(mix(rgb, vec3(0.30, 0.285, 0.26), peel.mul(0.2)));
    tint(rgb.mul(photo.sample(skin.div(metres))).mul(hairline.mul(0.15).oneMinus()));
    surface.relief.assign(worldNoise(skin.mul(2.2)).mul(0.006).sub(peel.mul(0.004)).sub(hairline.mul(0.003)));
  },

  worn({ photo }, isLane) {
    const across = isLane ? span.x : float(-1);
    const patches = worldNoise(spot.mul(0.35)).toVar();
    const fine = worldNoise(spot.mul(2.3)).toVar();
    const jagged = worldNoise(spot.mul(11)).sub(0.5).toVar();
    const crack = smoothstep(0.62, 0.78, patches).mul(smoothstep(10, 32, away).oneMinus()).toVar();
    If(crack.greaterThan(0), () => {
      const vein = abs(worldNoise(spot.mul(1.9).add(jagged.mul(0.35)).add(fine.mul(0.6))).sub(0.5));
      crack.mulAssign(smoothstep(0, 0.012, vein).oneMinus());
    });
    tint(rgb.mul(patches.mul(0.24).add(fine.mul(0.06)).add(0.86)));
    const repair = smoothstep(0.78, 0.8, worldNoise(spot.mul(vec2(0.16, 0.21)).add(60)).add(fine.mul(0.04))).toVar();
    tint(rgb.mul(vec3(1.02, 1, 0.97)).mul(mix(1, 0.78, repair)));
    if (isLane) {
      const lane = abs(fract(across.mul(2)).sub(0.5)).toVar();
      const wheels = smoothstep(0.02, 0.13, abs(lane.sub(0.24)).add(fine.sub(0.5).mul(0.05))).oneMinus();
      const oil = smoothstep(0, 0.1, lane.add(fine.sub(0.5).mul(0.06))).oneMinus();
      tint(rgb.mul(wheels.mul(0.13).add(oil.mul(0.2)).oneMinus()));
    }
    tint(mix(rgb, vec3(0.07, 0.066, 0.06), crack.mul(0.55).mul(repair.oneMinus())));
    tint(rgb.mul(photo.sample(spot.div(4))));
    if (isLane) {
      const dust = smoothstep(0.88, 1.06, abs(across.sub(0.5)).mul(2).add(fine.sub(0.5).mul(0.12)).add(jagged.mul(0.1)));
      tint(mix(rgb, vec3(0.21, 0.155, 0.1).mul(fine.mul(0.5).add(0.75)), dust.mul(0.8)));
    }
    const chips = photo.height.sub(0.5).mul(0.014);
    surface.relief.assign(patches.mul(0.01).add(chips).sub(crack.mul(repair.oneMinus()).mul(0.006)).add(repair.mul(0.006)));
    surface.roughness.assign(mix(0.93, 0.74, repair.mul(0.6).add(smoothstep(0.55, 0.9, fine).mul(0.3))));
  },

  verge({ photo }) {
    const edge = abs(span.x.sub(0.5)).mul(2).toVar();
    const drift = worldNoise(spot.mul(1.6)).mul(0.6).add(worldNoise(spot.mul(7)).mul(0.4)).toVar();
    const dust = smoothstep(0.62, 1, edge.add(drift.sub(0.5).mul(0.42))).toVar();
    const tracks = smoothstep(0, 0.17, abs(edge.sub(0.42))).oneMinus().mul(0.16);
    const soil = soilAt(spot, photo).mul(drift.mul(0.6).add(0.8));
    diffuseColor.assign(vec4(mix(vec3(0.05), soil, step(0.02, dust)), max(dust.mul(0.92), tracks)));
  },

  ragged({ photo }) {
    const fray = abs(span.x.sub(0.5)).mul(2)
      .add(worldNoise(spot.mul(0.9)).sub(0.5).mul(0.1))
      .add(worldNoise(spot.mul(6)).sub(0.5).mul(0.08))
      .add(worldHash(floor(spot.mul(45))).sub(0.5).mul(0.14));
    fray.greaterThan(0.95).discard();
    looks.dirt({ photo });
  },

  dirt({ photo }) {
    tint(soilAt(spot, photo).mul(clumpsAt(spot)));
    surface.relief.assign(groundRelief());
  },

  windows({ land }) {
    const facing = normalize(normalWorldGeometry).toVar();
    const along = dot(spot, normalize(vec2(facing.z.negate(), facing.x).add(1e-5))).toVar();
    const rise = positionWorld.y.sub(land(spot)).toVar();
    const cell = vec2(along, rise).div(3.2).toVar();
    const inside = abs(fract(cell).sub(vec2(0.5, 0.55))).toVar();
    const soft = clamp(fwidth(along).mul(0.4), 0.01, 0.3).toVar();
    const opening = smoothstep(soft.oneMinus().sub(0.76), soft.add(0.24), inside.x).oneMinus()
      .mul(smoothstep(soft.oneMinus().sub(0.8), soft.add(0.2), inside.y).oneMinus())
      .mul(smoothstep(0.3, 0.7, abs(facing.y)).oneMinus())
      .mul(step(0.22, worldHash(floor(cell))));
    const stain = worldNoise(vec2(along.mul(1.4), positionWorld.y.mul(0.2)));
    const damp = smoothstep(0, 1.2, rise).oneMinus();
    tint(rgb.mul(stain.mul(0.22).add(0.68)).mul(damp.mul(0.45).oneMinus()));
    tint(mix(rgb, vec3(0.05, 0.065, 0.075).mul(worldHash(floor(cell).add(9)).add(0.7)), opening));
  },

  faded() {
    tint(rgb.mul(mix(0.32, 1, smoothstep(0.3, 0.52, worldNoise(spot.mul(3.1)).mul(0.55).add(worldNoise(spot.mul(17)).mul(0.45))))));
  },

  paver() {
    tint(rgb.mul(worldNoise(spot.mul(0.5)).mul(0.35).add(0.8)));
  },

  gravel() {
    const grit = worldNoise(spot.mul(26)).mul(0.6).add(worldNoise(spot.mul(11)).mul(0.3)).add(worldNoise(spot.mul(0.4)).mul(0.2));
    tint(rgb.mul(grit.add(0.4)));
  },

  sand() {
    const grain = worldNoise(spot.mul(2.8)).mul(0.12).add(worldNoise(spot.mul(12)).mul(0.08));
    const damp = smoothstep(0.35, 0.85, worldNoise(spot.mul(0.18).add(11)));
    tint(mix(vec3(0.84, 0.72, 0.48), vec3(0.68, 0.56, 0.36), damp.mul(0.45)).mul(grain.add(0.9)));
    surface.relief.assign(worldNoise(spot.mul(6)).mul(0.02));
  },

  ground({ photo, cover: coverAt }) {
    const wobble = vec2(worldNoise(spot.mul(0.45)), worldNoise(spot.mul(0.45).add(31))).sub(0.5);
    const cover = coverAt.near(spot.add(wobble.mul(4))).toVar();
    const brightest = max(cover.r, max(cover.g, cover.b)).toVar();
    const green = smoothstep(1.12, 1.35, cover.g.div(max(cover.r, 0.001)));
    const grey = green.oneMinus().mul(smoothstep(0.12, 0.3, brightest.sub(cover.b).div(max(brightest, 0.001))).oneMinus()).toVar();
    const meadow = worldNoise(spot.mul(0.075).add(5)).mul(0.6).add(worldNoise(spot.mul(0.21).add(19)).mul(0.4));
    const turf = worldNoise(spot.mul(1.45)).mul(0.55).add(worldNoise(spot.mul(6.5)).mul(0.45));
    const lowWet = smoothstep(0.5, 2.4, positionWorld.y).oneMinus().mul(smoothstep(0.28, 0.72, worldNoise(spot.mul(0.16).add(43)))).toVar();
    const mossyShade = mix(cover.mul(vec3(0.68, 0.88, 0.56)), vec3(0.09, 0.13, 0.055), 0.38);
    const lush = mix(cover.mul(vec3(1.16, 1.12, 0.86)), cover.mul(vec3(1.30, 1.16, 0.74)), smoothstep(0.54, 0.86, meadow).mul(0.42));
    const richGreen = mix(lush, mossyShade, lowWet.mul(0.52)).mul(turf.mul(0.28).add(0.86));
    const dampEarth = lowWet.mul(smoothstep(0.45, 0.82, worldNoise(spot.mul(0.9).add(12))));
    const soil = mix(soilAt(spot, photo), vec3(0.11, 0.09, 0.055), dampEarth.mul(0.55));
    tint(mix(richGreen, soil, grey).mul(clumpsAt(spot)).mul(worldNoise(spot.mul(52)).mul(0.36).add(0.82)));
    surface.relief.assign(groundRelief());
  },
};

function wetSurface(wetness) {
  surface.puddle.assign(smoothstep(0.5, 0.66, worldNoise(spot.mul(0.24).add(31)).mul(0.72).add(worldNoise(spot.mul(1.4)).mul(0.28))));
  surface.gloss.assign(mix(0.5, 0.97, surface.puddle).mul(wetness));
  surface.roughness.assign(mix(surface.roughness, mix(0.4, 0.08, surface.puddle), wetness));
  tint(rgb.mul(surface.gloss.mul(0.62).oneMinus()));
}

function soaked(wetness) {
  const faceUp = smoothstep(0.3, 0.8, normalize(normalWorldGeometry).y);
  tint(rgb.mul(wetness.mul(mix(0.2, 0.42, faceUp)).oneMinus()));
  surface.roughness.assign(mix(surface.roughness, 0.62, wetness.mul(0.7)));
}

export function worldMaterial(material, { look: [name, ...settings], photo, land, cover, bump = 1, useNormal = true, wettable = false, wetness }) {
  const wet = live(wetness);
  const surfaces = {
    photo: photo && createPhoto(photo),
    land: land && createLand(land),
    cover: cover && createCover(cover),
  };
  const hasPhotoNormal = Boolean(photo) && useNormal;

  const normalNode = Fn(() => {
    const flat = normalView.toVar();
    const near = smoothstep(14, 50, away).oneMinus().toVar();
    const normal = reliefNormal(vec3(materialNormal).toVar(), surface.relief.mul(near)).toVar();
    if (hasPhotoNormal) normal.assign(surfaces.photo.bumped(normal, near.mul(bump)));
    if (wettable) normal.assign(normalize(mix(normal, flat, surface.gloss.mul(mix(0.7, 1, surface.puddle)))));
    return normal;
  })();

  return dress(material, {
    key: [name, ...settings, bump, useNormal, wettable].join(),
    slots: {
      normalNode,
      roughnessNode: surface.roughness,
      ...(photo && { aoNode: surface.occlusion }),
      ...(wettable && { outputNode: vec4(output.rgb, surface.gloss.mul(wet).oneMinus()) }),
    },
    paint() {
      surface.relief.assign(0);
      surface.occlusion.assign(1);
      surface.roughness.assign(materialRoughness);
      looks[name](surfaces, ...settings);
      if (wettable) wetSurface(wet);
      else soaked(wet);
    },
  });
}
