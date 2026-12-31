import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { createKit } from '../attractions/kit.js';

const [STONE, WHITE, IRON, GOLD, DARK] = ['#8a8276', '#f1ede2', '#5c5f5e', '#c9a45a', '#22262a'];

function lighthouse(kit, { height, sides, colors, paint }) {
  const [foot, neck] = [height * 0.115, height * 0.07];
  const tower = height - 5.2;
  const rings = paint === 'spiral' ? 40 : 7;
  const radiusAt = (share) => foot + (neck - foot) * share ** 0.8;
  kit.cylinder({ radius: foot + 1.4, height: 1.1, sides, color: STONE });
  for (let i = 0; i < rings; i++) {
    const part = { y: 1 + (i * tower) / rings, radius: radiusAt(i / rings), topRadius: radiusAt((i + 1) / rings), height: tower / rings, sides };
    if (paint !== 'spiral') kit.cylinder({ ...part, color: colors[i % 2] });
    else {
      kit.cylinder({ ...part, color: colors[0] });
      for (const half of [0, 1]) { // two ribbons wind up round the tower
        for (let k = 0; k < 4; k++) {
          const turn = (i / rings) * Math.PI * 4 + half * Math.PI + k * 0.24;
          const out = (part.radius + part.topRadius) / 2 - 0.35;
          kit.box({ x: Math.sin(turn) * out, z: Math.cos(turn) * out, y: part.y, width: part.radius * 0.3, height: part.height + 0.05, depth: 0.9, turn, color: colors[1], solid: false });
        }
      }
    }
  }
  for (let y = 7; y < tower - 3; y += 7) kit.box({ y, z: radiusAt(y / tower) - 0.2, width: 0.9, height: 1.7, depth: 0.5, color: DARK });
  kit.box({ y: 1, z: foot, width: 1.5, height: 2.5, depth: 0.6, color: DARK });
  kit.cylinder({ y: tower + 1, radius: neck + 1.3, height: 0.35, sides, color: STONE }); // the gallery
  for (let i = 0; i < 16; i++) {
    const turn = (i / 16) * Math.PI * 2;
    kit.box({ x: Math.sin(turn) * (neck + 1.15), z: Math.cos(turn) * (neck + 1.15), y: tower + 1.3, width: 0.07, height: 1.1, depth: 0.07, color: IRON });
  }
  kit.cylinder({ y: tower + 2.35, radius: neck + 1.17, height: 0.07, sides: 16, color: IRON });
  kit.cylinder({ y: tower + 1.3, radius: neck * 0.72, height: 2.4, sides: 12, color: '#bcd6dc' });
  kit.cylinder({ y: tower + 1.6, radius: neck * 0.35, height: 1.7, sides: 8, color: '#fff3c4' });
  kit.dome({ y: tower + 3.7, radius: neck * 0.85, height: 1.4, color: '#b5251f' });
  kit.cylinder({ y: tower + 5, radius: 0.07, height: 1.3, sides: 6, color: IRON });
  kit.box({ x: foot + 7, width: 7, height: 3, depth: 5, color: WHITE });
  kit.hipRoof({ x: foot + 7, y: 3, width: 8, height: 1.6, depth: 6, color: '#8f3f2c' });
}

/** The great bird, fallen on its back on the hilltop with one wing cut off. */
function jatayu(kit) {
  const [BIRD, FEATHER, SHADE] = ['#a5937a', '#8f7d66', '#75664f'];
  kit.cylinder({ radius: 44, topRadius: 34, height: 9, sides: 22, color: '#7d766c' });
  kit.cylinder({ y: 9, radius: 33, topRadius: 27, height: 4, sides: 18, color: '#8a8378' });
  const y = 13;
  kit.limb({ points: [[-19, y + 2, 0, 1.5], [-14, y + 4, 0, 5], [-5, y + 5, 0, 7.6], [4, y + 5, 0, 7.4], [11, y + 4.5, 0.6, 5], [16, y + 5, 1.6, 3.4], [21, y + 7.5, 3, 2.9], [25, y + 10, 3.8, 2.6]], sides: 20, color: BIRD }); // the body, breast upward, and the neck
  for (let row = 0; row < 7; row++) { // breast feathers
    for (let i = -3; i <= 3; i++) {
      const lean = i * 0.36 + (row % 2) * 0.18;
      const round = 7.7 - Math.abs(row - 3) * 0.45;
      kit.ball({ x: -11 + row * 3.4, y: y + 4.7 + Math.cos(lean) * round * 0.97, z: Math.sin(lean) * round * 0.97, width: 4.6, height: 0.9, depth: 2.6, color: (row + i) % 2 ? FEATHER : BIRD });
    }
  }
  kit.ball({ x: 27, y: y + 11, z: 4, width: 8, height: 6.6, depth: 6.4, color: BIRD });
  kit.limb({ points: [[29, y + 11.4, 4.2, 2.3], [32.5, y + 11.8, 4.6, 1.8], [35.4, y + 10.6, 4.9, 1.1], [36.4, y + 8.2, 5, 0.15]], color: '#5d4a33' }); // the hooked beak
  for (const side of [-1, 1]) {
    kit.ball({ x: 28.6, y: y + 12.2, z: 4 + side * 2.75, width: 1.3, height: 1, depth: 0.8, color: DARK });
    kit.limb({ points: [[-8, y + 9, side * 3.6, 2.6], [-10, y + 14, side * 4.6, 1.7], [-9, y + 18.5, side * 5, 1]], color: FEATHER }); // a leg drawn up, claws open
    for (let i = 0; i < 4; i++) {
      const turn = i * 1.35;
      const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
      kit.limb({ points: [[-9, y + 18.2, side * 5, 0.75], [-9 + dx * 1.8, y + 19.6, side * 5 + dz * 1.8, 0.55], [-9 + dx * 2.6, y + 21.6, side * 5 + dz * 2.6, 0.08]], sides: 8, color: '#4b3d2b' });
    }
  }
  for (let row = 0; row < 4; row++) { // the wing it has left, spread over the rock
    for (let i = 0; i < 16 - row; i++) {
      const share = i / 15;
      const long = (19 - row * 4) * (0.6 + 0.4 * Math.sin(Math.PI * (0.2 + share * 0.6)));
      const turn = 0.1 - share * 0.75;
      const reach = 6 + long / 2;
      kit.ball({ x: 8 - share * 20 + Math.sin(turn) * reach, z: 1 + Math.cos(turn) * reach, y: y + 0.3 + row * 0.7, width: 2.5, height: 1, depth: long, turn, color: [SHADE, FEATHER, BIRD][(row + i) % 3] });
    }
  }
  kit.ball({ x: 5, z: -7, y: y + 4, width: 6, height: 5, depth: 2.4, color: '#8a4a3a' }); // where the other was cut
  for (let i = -4; i <= 4; i++) kit.ball({ x: -24 + Math.abs(i) * 0.7, z: i * 1.8, y: y + 0.8, width: 17, height: 1, depth: 2.6, turn: i * 0.09, color: i % 2 ? SHADE : FEATHER }); // the tail
  kit.box({ x: -34, z: -16, y: 9, width: 11, height: 4, depth: 7, color: WHITE });
}

/** Colonel Albert Henry's bridge of 1877: two pairs of stone towers and a deck hung from chains. */
function hangingBridge(kit) {
  const [span, deck] = [61, 5.5];
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const at = { x: end * span, z: side * 4.4 };
      kit.box({ ...at, width: 4.4, height: deck, depth: 3.2, color: STONE });
      kit.box({ ...at, y: deck, width: 3.4, height: 8.6, depth: 2.5, color: '#9b9183' });
      kit.box({ ...at, y: deck + 8.6, width: 4.2, height: 0.6, depth: 3.2, color: STONE });
      kit.hipRoof({ ...at, y: deck + 9.2, width: 3.6, height: 1.6, depth: 2.7, color: STONE });
      if (end === 1) { // the chains sag between the towers
        const chain = (x) => deck + 1.5 + 7 * (x / span) ** 2;
        kit.limb({ points: Array.from({ length: 13 }, (_, i) => -span + (i * span) / 6).map((x) => [x, chain(x), side * 3.6, 0.17]), sides: 6, color: IRON });
        for (let x = -span + 3; x < span; x += 4) kit.box({ x, z: side * 3.6, y: deck, width: 0.08, height: chain(x) - deck, depth: 0.08, color: IRON, solid: false });
      }
      for (let i = 0; i < 6; i++) kit.box({ x: end * (span + 3.6 + i * 2.6), z: side * 4.4, y: 0, width: 2.7, height: Math.max(0.8, deck + 6.4 - i * 2), depth: 1.1, color: STONE });
    }
    kit.box({ x: end * (span + 9), width: 18, height: deck - 0.1, depth: 6.6, color: '#867d70' });
  }
  for (let i = 0; i < 61; i++) kit.box({ x: -span + 1 + i * 2, y: deck - 0.3, width: 1.9, height: 0.3, depth: 6.4, color: i % 2 ? '#6d5139' : '#7a5d43', solid: false });
  for (const side of [-1, 1]) kit.box({ y: deck + 1, z: side * 3.3, width: span * 2, height: 0.08, depth: 0.08, color: IRON, solid: false });
}

/** The 18 m Shiva seated above the sea at Azhimala, with Ganga in his flying hair. */
function shiva(kit) {
  const [SKIN, HAIR, SKINS] = ['#7f8f9c', '#4a3527', '#a8803f'];
  kit.cylinder({ radius: 9, topRadius: 7.5, height: 3, sides: 14, color: '#6e675e' });
  kit.dome({ y: 2.6, radius: 6.8, height: 2.2, color: '#7d756a' });
  kit.limb({ points: [[-1, 5.2, 0, 1.6], [-3.6, 5.3, 1.6, 1.5], [-3.4, 4.9, 3.6, 1.2], [0.4, 4.7, 4.2, 0.8]], color: SKINS }); // one leg folded, one down
  kit.limb({ points: [[1, 5.2, 0, 1.6], [2.8, 5.6, 2.6, 1.45], [3, 4.8, 4.4, 1.15], [2.8, 2, 4.8, 0.7]], color: SKINS });
  for (const [x, y, z] of [[1, 4.6, 4.4], [2.8, 1.5, 5.3]]) kit.ball({ x, y, z, width: 1.2, height: 0.7, depth: 2, color: SKIN });
  kit.limb({ points: [[0, 4.4, 0, 2.3], [0, 6, 0, 2], [0, 8, 0.1, 2.5], [0, 9.8, 0, 2.9], [0, 10.9, 0, 1.6], [0, 11.6, 0.1, 0.9], [0, 12.8, 0.2, 0.9]], sides: 20, deep: 0.66, color: SKIN });
  for (const side of [-1, 1]) {
    kit.ball({ x: side * 1.15, y: 9.5, z: 1.35, width: 2.5, height: 1.5, depth: 0.75, color: SKIN });
    kit.ball({ x: side * 2.8, y: 10.1, z: 0, width: 1.9, height: 1.9, depth: 1.9, color: SKIN });
    kit.ball({ x: side * 0.5, y: 13.65, z: 1.42, width: 0.62, height: 0.24, depth: 0.3, color: DARK });
    kit.limb({ points: [[side * 0.2, 13.95, 1.5, 0.05], [side * 0.55, 14.02, 1.44, 0.09], [side * 0.95, 13.85, 1.2, 0.04]], sides: 6, color: HAIR });
    kit.ball({ x: side * 1.25, y: 13.3, z: 0.2, width: 0.4, height: 1, depth: 0.6, color: GOLD });
  }
  const arms = [
    [[-2.9, 10, 0, 0.9], [-4.1, 8, 0.6, 0.8], [-3.7, 6.6, 2.4, 0.6], [-3.5, 6.7, 3.6, 0.45]], // resting on the thigh
    [[2.9, 10, 0, 0.9], [4.6, 11.4, 0.2, 0.75], [3.6, 13.8, 0, 0.55], [2, 15.2, -0.2, 0.45]], // in the matted hair
    [[-2.8, 9.8, -0.7, 0.8], [-5, 9.4, -0.6, 0.68], [-5.9, 11.6, 0.2, 0.5], [-5.9, 12.6, 0.3, 0.4]], // the little drum
    [[2.8, 9.6, -0.7, 0.8], [5, 8.4, -0.4, 0.68], [5.9, 9.8, 0.9, 0.5], [6, 10.6, 1.1, 0.4]], // the trident
  ];
  for (const points of arms) {
    kit.limb({ points, color: SKIN });
    const [x, y, z, r] = points[3];
    kit.ball({ x, y, z, width: r * 2.6, height: r * 2.6, depth: r * 2.4, color: SKIN });
    kit.limb({ points: [points[2], points[2]].map(([a, b, c, wide], i) => [a, b + i * 0.4, c, wide + 0.12]), color: GOLD });
  }
  kit.ball({ y: 13.5, z: 0.25, width: 2.5, height: 3.1, depth: 2.6, color: SKIN });
  kit.limb({ points: [[0, 13.9, 1.45, 0.12], [0, 13.4, 1.68, 0.2], [0, 13.1, 1.66, 0.26]], sides: 8, color: SKIN });
  kit.ball({ y: 12.72, z: 1.38, width: 0.8, height: 0.2, depth: 0.3, color: '#8a5a50' });
  kit.ball({ y: 14.25, z: 1.38, width: 0.16, height: 0.5, depth: 0.2, color: GOLD });
  kit.ball({ y: 14.6, z: -0.35, width: 3.1, height: 2.7, depth: 3, color: HAIR });
  kit.ball({ y: 16.4, z: -0.2, width: 2, height: 2.4, depth: 2, color: HAIR });
  kit.limb({ points: [[0.7, 16.6, 0.7, 0.06], [1.1, 16.7, 0.8, 0.12], [1.2, 17.1, 0.8, 0.03]], sides: 8, color: '#e8e4d2' }); // the moon
  for (let i = 0; i < 9; i++) { // hair flying in the wind
    const [side, high] = [i % 2 ? 1 : -1, 13 + (i % 5) * 0.7];
    kit.limb({ points: [[side * 0.9, high + 0.6, -0.7, 0.42], [side * 3, high + 0.5, -1.4, 0.36], [side * 5, high - 0.5 + i * 0.12, -1.7, 0.25], [side * (6.4 + (i % 3)), high + 0.4 + i * 0.12, -2, 0.05]], sides: 8, color: HAIR });
  }
  kit.limb({ points: [[-1.7, 11.2, 0.6, 0.26], [-1, 9.6, 1.75, 0.28], [0.4, 9.2, 2, 0.28], [1.7, 11.2, 0.6, 0.24]], sides: 10, color: '#3f4a3a' }); // the snake
  kit.cylinder({ x: 6, z: 1.3, y: 3, radius: 0.13, height: 13, sides: 8, color: GOLD }); // the trident
  for (const side of [-1, 0, 1]) kit.limb({ points: [[6, 15.4, 1.3, 0.12], [6 + side * 0.8, 16.1, 1.3, 0.13], [6 + side * 0.75, side ? 17.4 : 18, 1.3, 0.02]], sides: 8, color: GOLD });
  kit.cylinder({ x: -5.9, z: 0.3, y: 12.7, radius: 0.6, topRadius: 0.15, height: 0.7, color: GOLD });
  kit.cylinder({ x: -5.9, z: 0.3, y: 13.4, radius: 0.15, topRadius: 0.6, height: 0.7, color: GOLD });
}

/** The railway viaduct at Kazhuthurutty, stone and lime since 1904. */
function arches(kit) {
  const [count, bay, tall, wide] = [13, 7.9, 24, 5.2];
  for (let i = 0; i <= count; i++) {
    const x = (i - count / 2) * bay;
    kit.box({ x, width: 2.6, height: 3, depth: wide + 1.6, color: '#6f675b' });
    kit.box({ x, y: 3, width: 1.9, height: tall - 6.4, depth: wide, color: i % 2 ? '#8d8371' : '#857b6b' });
    kit.box({ x, y: tall - 3.8, width: 2.5, height: 0.5, depth: wide + 0.5, color: '#756c5e' });
    if (i === count) break;
    for (let k = 0; k < 9; k++) { // each arch, stepped round
      const turn = (Math.PI * (k + 0.5)) / 9;
      const top = Math.sin(turn) * 3;
      kit.box({ x: x + bay / 2 - Math.cos(turn) * 3, y: tall - 3.3 + top, width: 1.15, height: 3.4 - top, depth: wide, color: '#8a806f', solid: false });
    }
  }
  const long = count * bay + 14;
  kit.box({ y: tall, width: long, height: 0.8, depth: wide + 0.6, color: '#7b7264', solid: false });
  for (const side of [-1, 1]) {
    kit.box({ y: tall + 0.8, z: side * (wide / 2 + 0.1), width: long, height: 0.9, depth: 0.4, color: '#8d8371', solid: false });
    kit.box({ y: tall + 0.95, z: side * 0.5, width: long, height: 0.16, depth: 0.08, color: '#6b4a38', solid: false });
  }
  for (let x = -long / 2; x < long / 2; x += 0.8) kit.box({ x, y: tall + 0.8, width: 0.25, height: 0.14, depth: 1.9, color: '#5b5146', solid: false });
}

const builders = { lighthouse, jatayu, 'hanging-bridge': hangingBridge, shiva, arches };

export function buildLandmark(sight) {
  const kit = createKit();
  builders[sight.kind](kit, sight);
  const { geometry, colliders } = kit.finish();
  return { geometry: toCreasedNormals(geometry, 0.7), colliders };
}
