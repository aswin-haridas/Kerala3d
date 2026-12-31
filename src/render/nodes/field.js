import {
  attribute, cameraPosition, cameraViewMatrix, diffuseColor, distance, dot, float, floor, Fn, fract, If, ivec2, length, mat3, max, mix, mod, normalLocal, positionLocal,
  select, sin, smoothstep, step, textureLoad, texture, varyingProperty, vec2, vec3,
} from 'three/tsl';
import { dress, live } from './surface.js';
import { createCover, createLand } from './world.js';
import { wildCover } from './wild.js';
import { windAt } from './wind.js';

const bladeColor = varyingProperty('vec3', 'vGrass');

const breeze = (wrapped, now) => {
  const slow = sin(now.mul(1.45).add(wrapped.x.mul(0.14)).add(wrapped.y.mul(0.10))).mul(0.09);
  const quick = sin(now.mul(2.15).sub(wrapped.x.mul(0.09)).add(wrapped.y.mul(0.17))).mul(0.45 * 0.065);
  const flutter = sin(now.mul(3.1).add(wrapped.x.mul(0.85)).add(wrapped.y.mul(0.65))).mul(0.032);
  return slow.add(quick).add(flutter).add(0.035);
};

function createWildGround({ uWild, uHilly, uWildCover, uWildCorner, uWildLand }, coverAt, landAt, { landSize, coverMetres }) {
  const [wild, hilly, corner] = [uWild, uHilly, uWildCorner].map(live);
  const photo = texture(uWildCover.value);
  const landTexel = (cell) => textureLoad(uWildLand.value, ivec2(mod(cell, landSize))).rg;

  const coverHere = (spot) => {
    const wildPhoto = photo.sample(spot.sub(corner).div(coverMetres)).level(0).rgb;
    return select(wild.lessThan(0.5), coverAt(spot), wildCover(wildPhoto));
  };
  const landHere = (spot) => {
    const cell = floor(spot).toVar();
    const part = spot.sub(cell).toVar();
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, z]) => landTexel(cell.add(vec2(x, z))).r);
    const mountain = mix(mix(corners[0], corners[1], part.x), mix(corners[2], corners[3], part.x), part.y);
    return select(hilly.lessThan(0.5), landAt(spot), mountain);
  };
  const growth = (spot, cover) => {
    const grown = mix(0.35, 1, smoothstep(0.88, 1.12, cover.g.div(max(cover.r, 0.001)))).toVar();
    const cell = floor(spot).toVar();
    const here = landTexel(cell).toVar();
    const slope = vec2(landTexel(cell.add(vec2(2, 0))).r, landTexel(cell.add(vec2(0, 2))).r).sub(here.r).toVar();
    const up = dot(slope, slope).mul(0.25).add(1).inverseSqrt();
    const onSlope = grown.mul(smoothstep(0.05, 0.4, here.g).oneMinus()).mul(smoothstep(0.7, 0.8, up));
    return select(hilly.lessThan(0.5), grown, onSlope);
  };
  return { wild, coverHere, landHere, growth };
}

const patchiness = (wrapped, [ax, ay, ap], [bx, by, bp]) => [
  sin(wrapped.x.mul(ax).add(wrapped.y.mul(ay)).add(ap)).mul(0.5).add(0.5),
  sin(wrapped.x.mul(bx).add(wrapped.y.mul(by)).add(bp)).mul(0.5).add(0.5),
];

const fields = {
  grass({ root, wrapped, cover, green, mask, reach, tile, wild, tip }) {
    const seeds = [fract(root.x.mul(7.31).add(root.y.mul(1.17))), fract(root.y.mul(3.73).add(root.x.mul(2.09)))];
    const [patchA, patchB] = patchiness(wrapped, [0.11, 0.07, 0], [0.23, -0.19, 1.7]);
    const clump = smoothstep(0.30, 0.86, patchA.mul(0.62).add(patchB.mul(0.38))).toVar();
    const lush = max(smoothstep(0.15, 0.24, cover.g), wild.mul(0.6)).toVar();
    const tall = mask.g.mul(0.52).add(mask.b.mul(0.24)).add(clump.mul(0.34)).add(1).toVar();
    const fade = smoothstep(tile * 0.36, tile * 0.49, reach).oneMinus();
    const size = green.mul(smoothstep(0.06, 0.40, mask.r).oneMinus()).mul(fade).mul(mix(0.46, 0.90, lush)).mul(seeds[0].mul(0.72).add(0.62));
    const lushTip = mix(vec3(1.10, 1.24, 0.58), vec3(1.36, 1.24, 0.54), seeds[1]);
    const dryTip = mix(lushTip, vec3(1.32, 1.16, 0.62), smoothstep(0.62, 0.92, patchA).mul(mask.g.oneMinus()).mul(0.48));
    const tipColor = mix(dryTip, vec3(0.88, 1.18, 0.54), mask.g.mul(0.55));
    const blade = cover.mul(mix(vec3(0.28, 0.34, 0.18), tipColor, max(tip, 1e-4).pow(1.15)));
    return {
      size, tall, wide: lush.mul(0.8).add(clump.mul(0.22)).add(1), sink: 0.02, sway: tip.mul(tip),
      color: blade.mul(mix(vec3(1), vec3(1.35, 1.2, 0.62), wild)),
    };
  },
  flowers({ root, wrapped, green, mask, reach, tile, tip }) {
    const seed = fract(root.x.mul(11.73).add(root.y.mul(5.31))).toVar();
    const [driftA, driftB] = patchiness(wrapped, [0.13, -0.09, 0.6], [0.27, 0.21, 2.4]);
    const cluster = smoothstep(0.56, 0.84, driftA.mul(0.6).add(driftB.mul(0.4)).add(mask.g.mul(0.22)).add(mask.b.mul(0.18)));
    const fade = smoothstep(tile * 0.32, tile * 0.46, reach).oneMinus();
    const petal = select(seed.lessThan(0.36), vec3(0.95, 0.92, 0.80), select(seed.lessThan(0.68), vec3(0.94, 0.78, 0.24), select(seed.lessThan(0.88), vec3(0.88, 0.52, 0.60), vec3(0.76, 0.64, 0.88))));
    return {
      size: green.mul(smoothstep(0.05, 0.35, mask.r).oneMinus()).mul(cluster).mul(fade).mul(seed.mul(0.58).add(0.72)),
      tall: mask.g.mul(0.35).add(mask.b.mul(0.18)).add(1), wide: float(1), sink: 0, sway: float(0.92),
      color: mix(vec3(0.44, 0.36, 0.14), petal, smoothstep(0.45, 0.92, tip)),
    };
  },
};

const GREENEST = { grass: [0.80, 1.10], flowers: [1.16, 1.46] };

export function fieldMaterial(material, kind, { uniforms, land, cover, tile, maskSpan, camp, wildSizes }) {
  const [centre, centreInTile, maskCentre, now] = [uniforms.uCentre, uniforms.uCentreInTile, uniforms.uMaskCentre, uniforms.uTime].map(live);
  const ground = createWildGround(uniforms, createCover(cover).flat, createLand(land), wildSizes);
  const roadMask = texture(uniforms.uRoadMask.value);

  const maskAt = (spot) => {
    const at = spot.sub(maskCentre).div(maskSpan).add(0.5).toVar();
    const inside = at.x.greaterThanEqual(0).and(at.x.lessThanEqual(1)).and(at.y.greaterThanEqual(0)).and(at.y.lessThanEqual(1));
    return select(inside, roadMask.sample(vec2(at.x, at.y.oneMinus())).level(0).rgb, vec3(0));
  };

  const planted = Fn(() => {
    const root = attribute('root', 'vec2');
    const tip = attribute('tip', 'float');
    const fromCentre = mod(root.sub(centreInTile), tile).sub(tile / 2).toVar();
    const wrapped = fromCentre.add(centre).toVar();
    const coverColor = ground.coverHere(wrapped).toVar();
    const warmth = coverColor.div(max(coverColor.r, 0.001)).toVar();
    const tended = smoothstep(...GREENEST[kind], warmth.g).mul(smoothstep(0.85, 1.1, warmth.b).oneMinus());
    const green = mix(tended, ground.growth(wrapped, coverColor), ground.wild).mul(step(camp.radius, distance(wrapped, vec2(camp.x, camp.z))));
    const plant = fields[kind]({ root, wrapped, cover: coverColor, green, mask: maskAt(wrapped).toVar(), reach: length(fromCentre), tile, wild: ground.wild, tip });
    const size = plant.size.toVar();
    const placed = vec3(0).toVar();
    bladeColor.assign(vec3(0));
    If(size.greaterThan(0.001), () => {
      const turned = positionLocal.sub(vec3(root.x, 0, root.y));
      const sway = breeze(wrapped, now).mul(windAt(wrapped)).mul(plant.sway).mul(plant.tall).mul(size);
      placed.assign(turned.mul(vec3(plant.wide, plant.tall, plant.wide)).mul(size));
      placed.addAssign(vec3(fromCentre.x.add(sway.mul(0.88)), ground.landHere(wrapped).sub(plant.sink), fromCentre.y.add(sway.mul(0.52))));
      bladeColor.assign(plant.color);
    });
    normalLocal.assign(vec3(0, 1, 0));
    return placed;
  })();

  return dress(material, {
    key: `field:${kind}`,
    slots: { positionNode: planted, normalNode: cameraViewMatrix.transformDirection(vec3(0, 1, 0)) },
    viewPosition: () => mat3(cameraViewMatrix).mul(positionLocal.sub(vec3(cameraPosition.x.sub(centre.x), cameraPosition.y, cameraPosition.z.sub(centre.y)))),
    paint() { diffuseColor.rgb.assign(bladeColor); },
  });
}
