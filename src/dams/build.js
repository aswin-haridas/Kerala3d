import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { CREST_WIDTH } from './dams.js';

// Matches FLANK and valley() in scripts/build-heights.py: how much of a dam lies on the sides of its valley.
const FLANK = { arch: 0.46, gravity: 0.36, masonry: 0.3, earth: 0.25, barrage: 0.08 };
const ABOVE_BED = 0.93; // the rest of the published height is foundation
const BURIED = 7; // metres a dam goes on down into the ground
const STATION = 9; // metres between cross-sections
const [GATE_HEIGHT, GATE_WIDTH, PIER] = [7, 11, 2.6];
const PARAPET = 1.05;
const TEXTURE = 32; // metres one picture of the surface covers

const LOOKS = {
  arch: { face: '#cbc8bd', top: '#a5a299', wall: '#d3d0c5' },
  gravity: { face: '#c2bfb4', top: '#96938a', wall: '#d2cfc4' },
  masonry: { face: '#a39b8d', top: '#8f8b82', wall: '#cdc6b4' },
  earth: { face: '#6f7f45', wet: '#8b8477', top: '#8a7f6d', wall: '#d8d3c4' },
  barrage: { face: '#a29e93', top: '#8f8c84', wall: '#d0ccc0' },
};
const [GATE, STEEL, CABIN, CHUTE, LAMP] = ['#46606a', '#6d7678', '#d9d2b8', '#d6d3c8', '#e8e4d4'];

export const valley = (kind, share) => Math.min(1, Math.max(0, Math.min(share, 1 - share) / FLANK[kind])) ** 0.8;
const fade = (t) => t * t * (3 - 2 * t);

/** A dam's cross-section as [metres downstream, metres above the crest], from its wet foot, over the top, to its dry foot. */
export function section(kind, depth) {
  const half = CREST_WIDTH[kind] / 2;
  if (kind === 'arch') {
    const levels = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
    const bulge = (share) => -0.13 * depth * Math.sin(Math.PI * 0.78 * share); // leans into the water, most of all halfway down
    const thick = (share) => half + 6.1 * share;
    return [...levels.map((share) => [bulge(share) - thick(share), -share * depth]).reverse(), ...levels.map((share) => [bulge(share) + thick(share), -share * depth])];
  }
  if (kind === 'earth') {
    const foot = Math.max(0, depth / 2);
    const ledge = depth > 22 ? 4 : 0; // a level bench halfway down
    return [[-half - depth * 2.4, -depth], [-half, 0], [half, 0], [half + foot * 2.1, -foot], [half + foot * 2.1 + ledge, -foot], [half + foot * 4.2 + ledge, -depth]];
  }
  const neck = Math.min(depth, 8);
  return [[-half - depth * 0.04, -depth], [-half, 0], [half, 0], [half, -neck], [half + (depth - neck) * 0.72, -depth]];
}

/** The rounded lip that water runs over between the gates. */
function spillway(kind, depth) {
  const half = CREST_WIDTH[kind] / 2;
  const slope = kind === 'barrage' ? 0.9 : 0.72;
  const lip = -GATE_HEIGHT;
  const fall = Math.max(1, depth - GATE_HEIGHT - 3);
  return [[-half - depth * 0.04, -depth], [-half - 0.5, lip - 1], [-half + 1.4, lip], [0, lip - 0.3], [half * 0.7, lip - 2], [half + 0.4 + fall * slope, -depth]];
}

function bays({ kind, gates }, length) {
  if (!gates) return null;
  const most = length * (kind === 'barrage' ? 0.94 : 0.62);
  const width = Math.min(GATE_WIDTH, (most - PIER) / gates - PIER);
  const span = gates * (width + PIER) + PIER;
  return { width, from: (length - span) / 2, to: (length + span) / 2 };
}

function createLine(crest) {
  const reach = [0];
  for (let i = 1; i < crest.length; i++) reach.push(reach[i - 1] + Math.hypot(crest[i][0] - crest[i - 1][0], crest[i][1] - crest[i - 1][1]));
  const length = reach.at(-1);
  const pointAt = (along) => {
    let i = 1;
    while (i < crest.length - 1 && reach[i] < along) i++;
    const t = (along - reach[i - 1]) / (reach[i] - reach[i - 1]); // runs on straight past the ends
    return [crest[i - 1][0] + (crest[i][0] - crest[i - 1][0]) * t, crest[i - 1][1] + (crest[i][1] - crest[i - 1][1]) * t];
  };
  return {
    length,
    /** Where the crest is, and which way lies along it and downstream of it. */
    at(along) {
      const [[x, z], [ax, az], [bx, bz]] = [along, along - 4, along + 4].map(pointAt);
      const size = Math.hypot(bx - ax, bz - az);
      const [dx, dz] = [(bx - ax) / size, (bz - az) / size];
      return { x, z, dx, dz, outX: -dz, outZ: dx };
    },
  };
}

/** Builds a dam about its own middle, as a concrete part, an earth part, and the boxes a car cannot pass. */
export function buildDam(dam) {
  const { kind, crest, height, gates } = dam;
  const look = LOOKS[kind];
  const half = CREST_WIDTH[kind] / 2;
  const line = createLine(crest);
  const middle = line.at(line.length / 2);
  const parts = { concrete: { position: [], color: [], uv: [] }, earth: { position: [], color: [], uv: [] } };
  const colliders = [];
  const tint = new THREE.Color();

  function corner(part, [x, y, z], u, v, shade) {
    part.position.push(x - middle.x, y, z - middle.z);
    part.color.push(tint.r * shade, tint.g * shade, tint.b * shade);
    part.uv.push(u / TEXTURE, v / TEXTURE);
  }
  /** A four-cornered face, given in order round its edge, seen from either side. */
  function face(part, color, [a, b, c, d], [u0, u1, v0, v1], shades = [1, 1, 1, 1]) {
    tint.set(color);
    const [au, bu, cu, du] = [[a, u0, v0, shades[0]], [b, u1, v0, shades[1]], [c, u1, v1, shades[2]], [d, u0, v1, shades[3]]];
    for (const [point, u, v, shade] of [au, bu, cu, au, cu, du]) corner(part, point, u, v, shade);
  }
  /** A box standing on the crest line: metres along it, downstream of it and above it. */
  function box(color, along, out, from, to, wide, deep) {
    const { x, z, dx, dz, outX, outZ } = line.at(along);
    const point = (i, j, y) => [x + dx * i * wide / 2 + outX * (out + j * deep / 2), y, z + dz * i * wide / 2 + outZ * (out + j * deep / 2)];
    const tall = to - from;
    for (const [[a, b], [c, d]] of [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]]]) {
      const size = a === c ? deep : wide;
      face(parts.concrete, color, [point(a, b, from), point(c, d, from), point(c, d, to), point(a, b, to)], [0, size, 0, tall]);
    }
    face(parts.concrete, color, [point(-1, 1, to), point(1, 1, to), point(1, -1, to), point(-1, -1, to)], [0, wide, 0, deep]);
  }

  const depthAt = (along) => height * ABOVE_BED * valley(kind, along / line.length) + BURIED;
  const place = ({ x, z, outX, outZ }, [out, y]) => [x + outX * out, y, z + outZ * out];

  const open = bays(dam, line.length);
  const spans = open ? [[-6, open.from, section, kind], [open.from, open.to, spillway, kind], [open.to, line.length + 6, section, kind]] : [[-6, line.length + 6, section, kind]];
  for (const [from, to, shape] of spans) {
    const count = Math.max(1, Math.ceil((to - from) / STATION));
    const spilling = shape === spillway;
    const isEarth = kind === 'earth' && !spilling;
    const part = isEarth ? parts.earth : parts.concrete;
    let before = null;
    for (let i = 0; i <= count; i++) {
      const along = from + ((to - from) * i) / count;
      const here = { along, frame: line.at(along), points: shape(kind, depthAt(along)) };
      if (before) {
        let run = 0;
        for (let k = 1; k < here.points.length; k++) {
          const [low, high] = [here.points[k - 1], here.points[k]];
          const size = Math.hypot(high[0] - low[0], high[1] - low[1]);
          const isTop = low[1] === 0 && high[1] === 0;
          const isWet = high[0] <= 0 && !isTop;
          const color = isTop ? look.top : isEarth && isWet ? look.wet : spilling && !isWet ? CHUTE : look.face;
          // Rain and seepage darken a dam towards its foot, a little differently from one pour to the next.
          const pour = 0.97 + 0.045 * (((Math.round(along / STATION) * 7) % 5) / 5);
          const [s, t] = [low, high].map(([, y]) => pour * (1 - 0.2 * fade(Math.min(1, -y / 60))));
          face(part, color, [place(before.frame, before.points[k - 1]), place(here.frame, low), place(here.frame, high), place(before.frame, before.points[k])], [before.along, here.along, run, run + size], [s, s, t, t]);
          run += size;
        }
        colliders.push(...blocks(before.along, here.along, spilling));
      }
      before = here;
    }
  }

  /** Railings on both sides of the crest, and the foot of the dam below. */
  function blocks(from, to) {
    const along = (from + to) / 2;
    const { x, z, dx, dz, outX, outZ } = line.at(along);
    const wall = (out) => ({ x: x + outX * out - middle.x, z: z + outZ * out - middle.z, hw: (to - from) / 2 + 0.2, hd: 0.3, r: Math.atan2(-dz, dx) });
    const outs = [-half + 0.1, half - 0.1];
    const depth = depthAt(along) - BURIED;
    if (depth > 9) outs.push(section(kind, depth).at(-1)[0] - 1);
    return along < 0 || along > line.length ? [] : outs.map(wall);
  }

  const pieces = Math.ceil(line.length / STATION);
  for (let i = 0; i < pieces; i++) {
    const [along, wide] = [((i + 0.5) * line.length) / pieces, line.length / pieces];
    for (const side of [-1, 1]) {
      box(look.wall, along, side * (half - 0.18), 0.35, PARAPET, wide + 0.05, 0.22);
      box(look.wall, along - wide / 2, side * (half - 0.18), 0, PARAPET + 0.25, 0.5, 0.36);
      if (i % 4 === 2) {
        box(STEEL, along, side * (half - 0.05), PARAPET, 6.2, 0.13, 0.13);
        box(LAMP, along, side * (half - 0.6), 6.1, 6.25, 0.3, 1.2);
      }
    }
  }

  if (open) {
    const { width, from } = open;
    for (let i = 0; i <= gates; i++) {
      const pier = from + PIER / 2 + i * (width + PIER);
      box(look.wall, pier, 1.5, -GATE_HEIGHT - 4, -0.05, PIER, half * 2 + 5);
      for (const side of [-1, 1]) box(look.wall, pier, side * (half + 0.6), 0, 7.6, 0.9, 0.9);
      box(look.wall, pier, 0, 7.6, 8.3, 0.9, half * 2 + 2.1);
      if (i === gates) break;
      const bay = pier + (width + PIER) / 2;
      box(look.top, bay, 0, -1.1, 0, width + 0.1, half * 2);
      box(GATE, bay, -half + 0.7, -GATE_HEIGHT, -1.1, width, 0.5);
      for (const level of [0.2, 0.5, 0.8]) box(STEEL, bay, -half + 1.1, -GATE_HEIGHT + level * 5.9, -GATE_HEIGHT + level * 5.9 + 0.35, width, 0.5);
      for (const side of [-1, 1]) box(look.top, bay, side * (half + 0.6), 7.6, 8.4, width + PIER, 1.3);
      box(CABIN, bay, 0, 8.4, 11, Math.min(5, width * 0.7), half * 2 - 1);
      box('#7a4a3a', bay, 0, 11, 11.35, Math.min(5.8, width * 0.8), half * 2);
    }
    // Walls that keep the falling water on its chute.
    for (const along of [from, open.to]) {
      const depth = depthAt(along);
      const profile = kind === 'earth' ? section('earth', depth) : spillway(kind, depth);
      const frame = line.at(along);
      tint.set(look.wall);
      for (const shift of [-0.6, 0.6]) {
        const slab = (out, y) => [frame.x + frame.outX * out + frame.dx * shift, y, frame.z + frame.outZ * out + frame.dz * shift];
        for (let k = 1; k < profile.length; k++) {
          const [[a, low], [b, high]] = [profile[k - 1], profile[k]];
          if (a === b) continue;
          face(parts.concrete, look.wall, [slab(a, -depth), slab(b, -depth), slab(b, Math.min(0, high + 2.4)), slab(a, Math.min(0, low + 2.4))], [a, b, 0, depth]);
        }
      }
      for (let k = 1; k < profile.length; k++) {
        const [[a, low], [b, high]] = [profile[k - 1], profile[k]].map(([out, y]) => [out, Math.min(0, y + 2.4)]);
        const lid = (out, y, shift) => [frame.x + frame.outX * out + frame.dx * shift, y, frame.z + frame.outZ * out + frame.dz * shift];
        face(parts.concrete, look.wall, [lid(a, low, -0.6), lid(b, high, -0.6), lid(b, high, 0.6), lid(a, low, 0.6)], [a, b, 0, 1.2]);
      }
    }
  }
  if (kind !== 'barrage' && kind !== 'earth') { // the tower over the water intake
    const along = line.length * 0.24;
    box(look.wall, along, -half - 4, -Math.min(depthAt(along), 30), 3.2, 6, 8);
    box(CABIN, along, -half - 4, 3.2, 7.4, 5.4, 6.4);
    box('#7a4a3a', along, -half - 4, 7.4, 7.9, 6.6, 7.6);
  }

  const geometries = Object.fromEntries(Object.entries(parts).filter(([, part]) => part.position.length).map(([name, { position, color, uv }]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return [name, toCreasedNormals(geometry, 0.5)]; // curved faces look smooth and corners stay sharp
  }));
  return { geometries, colliders, middle };
}
