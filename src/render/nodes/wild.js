import {
  abs, attribute, cameraPosition, clamp, diffuseColor, dot, floor, Fn, mat3, materialNormal, max, min, mix, mod, modelWorldMatrix, normalGeometry, positionGeometry, positionLocal, property,
  referenceAttribute, select, smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { away, dress, live, reliefNormal, surface, worldNoise } from './surface.js';

const reliefReach = property('float', 'surfaceReliefReach');

export const wildCover = Fn(([photo]) => {
  const green = smoothstep(0.95, 1.2, photo.g.div(max(photo.r, 0.001)));
  const tint = mix(vec3(0.20, 0.155, 0.08), vec3(0.085, 0.13, 0.036), green);
  const light = clamp(dot(photo, vec3(0.3, 0.6, 0.1)).mul(14), 0.6, 1.6);
  return mix(photo.mul(1.5), tint.mul(light), 0.62);
}).setLayout({ name: 'wildCover', type: 'vec3', inputs: [{ name: 'photo', type: 'vec3' }] });

function rockAt(spot) {
  const warp = worldNoise(spot.xz.mul(0.25)).mul(3).toVar();
  const strata = worldNoise(vec2(spot.y.mul(2.5).add(warp), spot.x.add(spot.z).mul(0.25))).toVar();
  const face = vec2(spot.x.add(spot.y), spot.z.sub(spot.y)).toVar();
  const lumps = worldNoise(face).mul(0.6).add(worldNoise(face.mul(4)).mul(0.4)).toVar();
  const closeness = smoothstep(12, 45, away).oneMinus();
  const grit = worldNoise(face.mul(13)).mul(0.6).add(worldNoise(face.mul(41)).mul(0.4)).sub(0.5).mul(closeness).toVar();
  const vein = abs(worldNoise(face.mul(0.75).add(lumps.mul(0.8)).add(grit.mul(0.15))).sub(0.5));
  const crack = smoothstep(0, 0.035, vein).oneMinus().mul(smoothstep(0.35, 0.65, warp.div(3))).toVar();
  const height = strata.mul(0.22).add(lumps.mul(0.2)).add(grit.mul(0.05)).sub(crack.mul(0.1));
  const bare = mix(vec3(0.085, 0.08, 0.07), vec3(0.29, 0.265, 0.225), clamp(strata.mul(0.5).add(lumps.mul(0.5)).add(grit.mul(0.7)), 0, 1));
  const mossy = mix(bare, vec3(0.075, 0.095, 0.035), smoothstep(0.55, 0.8, worldNoise(face.mul(0.5).add(9))).mul(0.5));
  return { stone: mossy.mul(crack.mul(0.55).oneMinus()), height };
}

const wildNormal = () => reliefNormal(vec3(materialNormal).toVar(), surface.relief.mul(reliefReach));

export function wildMaterial(material, { earth, tar, photo, roads, zones, detail }) {
  const place = modelWorldMatrix.element(3);
  const nearby = floor(cameraPosition.xz.div(4096)).mul(4096);
  const wildXZ = varying(positionGeometry.xz.add(place.xz));
  const spot = varying(vec3(positionGeometry.x.add(place.x.sub(nearby.x)), positionGeometry.y.add(place.y), positionGeometry.z.add(place.z.sub(nearby.y))));
  const up = varying(normalGeometry.y);
  const earthMap = texture(earth.map);
  const photoBox = photo && live(photo.box);
  const roadBox = roads && live(roads.box);

  const photoHere = () => (photo ? texture(photo.map).sample(wildXZ.sub(photoBox.xy).div(photoBox.zw)).rgb : diffuseColor.rgb);

  function zonesHere() {
    const near = attribute('zone', 'vec4');
    if (!roads) return near;
    const at = wildXZ.sub(roadBox.xy).div(roadBox.z).toVar();
    const inside = min(min(at.x, at.y), min(at.x.oneMinus(), at.y.oneMinus())).greaterThan(0);
    return vec4(select(inside, texture(roads.map).sample(at).rg, near.xy), near.zw);
  }

  function paint() {
    const fades = [[90, 280], [25, 80], [7, 26]].map(([from, to]) => smoothstep(from, to, away).oneMinus());
    const grain = [[2, 0.5], [9, 0.45], [31, 0.5]].map(([scale, weight], i) => worldNoise(spot.xz.mul(scale)).sub(0.5).mul(weight).mul(fades[i]));
    const turf = grain[0].add(grain[1]).add(grain[2]).add(0.5).toVar();
    const patches = worldNoise(wildXZ.mul(0.06)).mul(0.45).add(worldNoise(spot.xz.mul(0.25)).mul(0.55)).toVar();
    const cover = wildCover(photoHere()).toVar();
    const lush = smoothstep(0.95, 1.25, cover.g.div(max(cover.r, 0.001)));
    const soil = earthMap.sample(spot.xz.mul(0.25)).rgb.div(vec3(...earth.mean)).toVar();
    const bare = smoothstep(0.56, 0.78, worldNoise(spot.xz.mul(0.5)).mul(0.55).add(patches.mul(0.45))).mul(mix(0.85, 0.45, lush));
    const { stone, height } = rockAt(spot);
    const rock = smoothstep(0, 0.1, up.oneMinus().sub(0.21).add(patches.sub(0.5).mul(0.24)).add(turf.sub(0.5).mul(0.05))).toVar();

    const look = cover.mul(turf.add(0.5)).mul(mix(vec3(0.78, 0.94, 0.8), vec3(1.28, 1.12, 0.82), patches)).toVar();
    look.assign(mix(look, soil.mul(vec3(0.16, 0.10, 0.055)).mul(turf.mul(0.8).add(0.6)), bare));
    look.assign(mix(look, stone, rock));
    surface.roughness.assign(0.96);
    surface.relief.assign(mix(turf.mul(0.09), height, rock));
    reliefReach.assign(smoothstep(18, 110, away).oneMinus());
    if (zones) paintZones(look, soil, turf, patches);
    diffuseColor.rgb.assign(look);
  }

  function paintZones(look, soil, turf, patches) {
    const zone = zonesHere().toVar();
    const beach = smoothstep(0.3, 0.7, zone.w.add(patches.sub(0.5).mul(0.35))).toVar();
    const wet = smoothstep(-0.1, 0.55, spot.y.add(patches.sub(0.5).mul(0.25))).oneMinus().toVar();
    look.assign(mix(look, mix(vec3(0.36, 0.275, 0.17), vec3(0.13, 0.098, 0.062), wet).mul(turf.mul(0.56).add(0.72)), beach));
    const ragged = turf.sub(0.5).mul(0.7);
    const track = smoothstep(0.25, 0.7, zone.y.add(ragged.mul(zone.y))).toVar();
    const mud = smoothstep(0.15, 0.65, zone.z.add(ragged.mul(zone.z))).toVar();
    const asphalt = texture(tar.map).sample(spot.xz.mul(0.25)).rgb.div(vec3(...tar.mean));
    look.assign(mix(look, soil.mul(vec3(0.27, 0.135, 0.062)).mul(turf.mul(0.9).add(0.55)), track));
    look.assign(mix(look, soil.mul(vec3(0.05, 0.027, 0.014)), mud));
    look.assign(mix(look, asphalt.mul(vec3(0.075, 0.077, 0.08)).mul(turf.mul(0.4).add(0.8)), zone.x));
    surface.roughness.assign(mix(0.96, 0.35, max(mud, beach.mul(wet).mul(0.9))));
    surface.relief.mulAssign(max(max(zone.x, beach.mul(0.6)), max(track, mud)).mul(0.7).oneMinus());
  }

  const ducked = detail && Fn(() => {
    const covered = wildXZ.distance(live(detail.centre)).lessThan(detail.radius);
    return positionLocal.sub(vec3(0, select(covered, 60, 0), 0));
  })();
  return dress(material, {
    key: `wild:${Boolean(photo)}:${Boolean(roads)}:${zones}`,
    slots: { normalNode: Fn(wildNormal)(), roughnessNode: surface.roughness, ...(detail && { positionNode: ducked }) },
    paint,
  });
}

export function boulderMaterial(material) {
  const matrix = referenceAttribute('instanceMatrix', 'mat4');
  const spot = varying(mat3(matrix).mul(positionGeometry).add(mod(matrix.element(3).xyz, 64)));
  return dress(material, {
    key: 'boulder',
    slots: { normalNode: Fn(wildNormal)() },
    paint() {
      const { stone, height } = rockAt(spot.mul(1.5));
      diffuseColor.assign(vec4(stone, diffuseColor.a));
      surface.relief.assign(height.mul(0.5));
      reliefReach.assign(smoothstep(15, 70, away).oneMinus());
    },
  });
}
