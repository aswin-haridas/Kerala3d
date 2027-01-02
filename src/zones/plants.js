import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { geo, heightAt, HOME, inPocket } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { closestOnLine, frames, insidePolygon, resample } from '../geometry/polyline.js';
import { hash } from '../geometry/shapes.js';
import { SPECIES, TILE, tileKey } from '../world/tiles.js';
import { createTexture, normalMapFromCanvas } from './materials.js';
import { lanesInTile, roadClearance } from './roads.js';
import { nodes } from '../render/nodes.js';
import { drawAsLeaves } from '../render/leaves.js';
import { canopyGeometry, fruit, paintVertices, taperedLimb } from './trees/geometry.js';
import { shadeTree } from './trees/shade-tree.js';
import { jackfruitTree } from './trees/jackfruit.js';
import { mangoTree } from './trees/mango.js';
import { coconutPalm, PALM_TOP } from './trees/coconut-palm.js';

const CHUNK = TILE / 3;
const NEAR = 150;
const FAR = 1050;
const BANANA_TOP = 1.92;

function drawLeaf(ctx, x, y, len, wid, angle, r, g, b, veinTone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
  ctx.beginPath();
  ctx.moveTo(-len * 0.9, 0);
  ctx.quadraticCurveTo(0, -wid * 1.15, len, 0);
  ctx.quadraticCurveTo(0, wid * 1.15, -len * 0.9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(${(r * veinTone) | 0},${(g * veinTone) | 0},${(b * veinTone) | 0},0.45)`;
  ctx.lineWidth = Math.max(0.7, wid * 0.14);
  ctx.beginPath();
  ctx.moveTo(-len * 0.72, 0);
  ctx.lineTo(len * 0.78, 0);
  ctx.stroke();
  ctx.restore();
}

const leafTexture = () => createTexture(512, 512, (ctx, random) => {
  // Subtle branching twigs inside the spray for dimensional depth.
  ctx.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (random() - 0.5) * 0.2;
    const len = 95 + random() * 115;
    ctx.strokeStyle = `rgba(68,54,36,${0.65 + random() * 0.25})`;
    ctx.lineWidth = 4.5 - random() * 1.8;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 18, 256 + Math.sin(a) * 18);
    ctx.quadraticCurveTo(
      256 + Math.cos(a + 0.18) * len * 0.55,
      256 + Math.sin(a + 0.18) * len * 0.55,
      256 + Math.cos(a) * len,
      256 + Math.sin(a) * len,
    );
    ctx.stroke();
  }
  // Layered foliage: shadowed core -> mid canopy -> sunlit outer tips.
  const passes = [
    { count: 1600, maxR: 205, pow: 0.72, len: [10, 15], wid: [4.2, 6.2], base: [92, 118, 54], span: 0.36, vein: 0.74 },
    { count: 2400, maxR: 236, pow: 0.62, len: [8.5, 13.5], wid: [3.4, 5.2], base: [134, 162, 74], span: 0.44, vein: 0.8 },
    { count: 1450, maxR: 248, pow: 0.52, len: [6.5, 11], wid: [2.6, 4.4], base: [176, 200, 92], span: 0.42, vein: 1.16 },
  ];
  passes.forEach(({ count, maxR, pow, len, wid, base, span, vein }) => {
    for (let i = 0; i < count; i++) {
      const cluster = (Math.floor(random() * 11) / 11) * Math.PI * 2;
      const angle = cluster + (random() - 0.5) * 0.9;
      const reach = Math.pow(random(), pow) * (maxR - (Math.sin(cluster * 5) * 12));
      const tone = 1 - span * 0.45 + random() * span;
      const warm = (random() - 0.45) * 18;
      drawLeaf(
        ctx,
        256 + Math.cos(angle) * reach,
        256 + Math.sin(angle) * reach,
        len[0] + random() * (len[1] - len[0]),
        wid[0] + random() * (wid[1] - wid[0]),
        angle + (random() - 0.5) * 1.6,
        Math.min(255, Math.max(20, base[0] * tone + warm)),
        Math.min(255, Math.max(28, base[1] * tone + warm * 0.5)),
        Math.min(255, Math.max(16, base[2] * tone - warm * 0.2)),
        vein,
      );
    }
  });
});

const frondTexture = () => createTexture(256, 512, (ctx, random) => {
  // Central tapering rachis (petiole -> golden-green midrib -> slender tip).
  const spine = ctx.createLinearGradient(0, 512, 0, 8);
  spine.addColorStop(0, '#96874a');
  spine.addColorStop(0.28, '#b5b25f');
  spine.addColorStop(0.85, '#c4c26f');
  spine.addColorStop(1, '#a9aa58');
  ctx.fillStyle = spine;
  ctx.beginPath();
  ctx.moveTo(121, 512);
  ctx.lineTo(135, 512);
  ctx.lineTo(130, 12);
  ctx.lineTo(126, 12);
  ctx.closePath();
  ctx.fill();

  // Feathered curved pinnae (leaflets) with airy sunlight gaps.
  for (let y = 14; y < 482; y += 6.5) {
    const t = (y - 14) / 468;
    const tipFade = Math.sin(Math.min(1, t / 0.16) * Math.PI * 0.5);
    const baseFade = t > 0.8 ? Math.max(0.18, (1 - t) / 0.2) : 1;
    const span = 122 * tipFade * baseFade * (0.94 + random() * 0.1);
    [-1, 1].forEach((side) => {
      const tone = 0.68 + random() * 0.44 + (1 - t) * 0.1;
      const dryEdge = random() > 0.9;
      const r = Math.min(255, (dryEdge ? 174 : 138) * tone);
      const g = Math.min(255, (dryEdge ? 168 : 178) * tone);
      const b = Math.min(255, (dryEdge ? 76 : 74) * tone);
      const drop = 34 + (1 - Math.abs(t - 0.45)) * 18 + random() * 14;
      const bendX = 128 + side * span * 0.58;
      const bendY = y + drop * 0.34;
      const tipX = 128 + side * span;
      const tipY = y + drop;
      const halfW = 3.2 * (0.7 + baseFade * 0.3);
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.beginPath();
      ctx.moveTo(128 + side * 2, y - halfW * 0.8);
      ctx.quadraticCurveTo(bendX, bendY - halfW, tipX, tipY);
      ctx.quadraticCurveTo(bendX, bendY + halfW * 0.9, 128 + side * 2, y + halfW * 0.8);
      ctx.closePath();
      ctx.fill();
      // Faint pale leaflet mid-vein highlight.
      ctx.strokeStyle = `rgba(218,224,132,${0.25 + random() * 0.2})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(128 + side * 3, y);
      ctx.quadraticCurveTo(bendX, bendY, tipX * 0.9 + (128 * 0.1), tipY * 0.92 + y * 0.08);
      ctx.stroke();
    });
  }
});

const bananaTexture = () => createTexture(256, 512, (ctx, random) => {
  const blade = ctx.createLinearGradient(0, 0, 256, 0);
  blade.addColorStop(0, '#729934');
  blade.addColorStop(0.24, '#8db544');
  blade.addColorStop(0.47, '#9ec352');
  blade.addColorStop(0.5, '#d5de8a');
  blade.addColorStop(0.53, '#9ec352');
  blade.addColorStop(0.76, '#84ab3c');
  blade.addColorStop(1, '#6d912f');
  ctx.fillStyle = blade;
  ctx.beginPath();
  ctx.moveTo(128, 6);
  ctx.bezierCurveTo(234, 48, 254, 180, 248, 390);
  ctx.quadraticCurveTo(240, 466, 144, 506);
  ctx.lineTo(112, 506);
  ctx.quadraticCurveTo(16, 466, 8, 390);
  ctx.bezierCurveTo(2, 180, 22, 48, 128, 6);
  ctx.closePath();
  ctx.fill();

  // Parallel lateral veins across the broad blade.
  for (let y = 24; y < 486; y += 7) {
    const shade = random() > 0.5 ? 'rgba(218,236,154,0.22)' : 'rgba(54,84,22,0.18)';
    ctx.strokeStyle = shade;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(72, y + 6, 8, y + 18);
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(184, y + 6, 248, y + 18);
    ctx.stroke();
  }

  // Prominent pale yellow-green central midrib.
  const rib = ctx.createLinearGradient(118, 0, 138, 0);
  rib.addColorStop(0, '#96b34d');
  rib.addColorStop(0.5, '#e2e99c');
  rib.addColorStop(1, '#8ca943');
  ctx.fillStyle = rib;
  ctx.beginPath();
  ctx.moveTo(126, 8);
  ctx.lineTo(130, 8);
  ctx.lineTo(138, 512);
  ctx.lineTo(118, 512);
  ctx.closePath();
  ctx.fill();

  // Characteristic tropical wind-torn splits along the leaf margins.
  const splits = Array.from({ length: 11 }, (_, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    const y = 70 + i * 35 + random() * 14;
    const reach = 26 + random() * 76;
    const w = 3.5 + random() * 6.5;
    const tipY = y + 11 + random() * 6;
    return { side, y, reach, w, tipY };
  });
  ctx.strokeStyle = 'rgba(132,114,48,0.52)';
  ctx.lineWidth = 4.2;
  splits.forEach(({ side, y, reach, w, tipY }) => {
    ctx.beginPath();
    ctx.moveTo(128 + side * 128, y - w);
    ctx.lineTo(128 + side * (128 - reach), tipY);
    ctx.lineTo(128 + side * 128, y + w + 2);
    ctx.stroke();
  });
  ctx.globalCompositeOperation = 'destination-out';
  splits.forEach(({ side, y, reach, w, tipY }) => {
    ctx.beginPath();
    ctx.moveTo(128 + side * 128, y - w);
    ctx.lineTo(128 + side * (128 - reach), tipY);
    ctx.lineTo(128 + side * 128, y + w + 2);
    ctx.closePath();
    ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
});

const barkTexture = () => createTexture(256, 256, (ctx, random) => {
  ctx.fillStyle = '#6f6152';
  ctx.fillRect(0, 0, 256, 256);
  // Deep vertical furrows & lighter corky ridges.
  for (let i = 0; i < 190; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const w = 2 + random() * 7;
    const h = 24 + random() * 70;
    const dark = random() > 0.45;
    const tone = dark ? 0.52 + random() * 0.28 : 1.05 + random() * 0.28;
    ctx.fillStyle = `rgb(${(112 * tone) | 0},${(98 * tone) | 0},${(82 * tone) | 0})`;
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }
  // Subtle Kerala moss & pale lichen flecks.
  for (let i = 0; i < 55; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const moss = random() > 0.42;
    ctx.fillStyle = moss ? `rgba(74,98,52,${0.2 + random() * 0.22})` : `rgba(164,166,142,${0.18 + random() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + random() * 10, 6 + random() * 16, random() * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
});

const SHRUB_LOBES = [
  [0, 1.45, 0, 1.12], [0.78, 0.88, 0.34, 0.92], [-0.72, 0.86, -0.32, 0.94], [0.05, 0.72, 0.68, 0.76],
];

function bananaStem() {
  const stem = taperedLimb(
    [[0, -0.15, 0], [0.02, 0.85, 0.01], [0, BANANA_TOP, 0]],
    (t) => 0.165 - t * 0.055 + Math.pow(Math.max(0, 1 - t / 0.18), 2) * 0.06,
    6, 7,
    {
      colorAt: (out, t) => {
        if (t < 0.22) out.set(0x7c6a42);
        else if (t < 0.6) out.set(0x7e9448);
        else out.set(0x93a84f);
      },
    },
  );
  // Curved fruiting stalk + green-yellow banana hands + purple-maroon vazhakoombu flower bud.
  const stalk = taperedLimb(
    [[0, BANANA_TOP - 0.05, 0.04], [0, BANANA_TOP + 0.18, 0.32], [0, BANANA_TOP - 0.35, 0.48], [0, BANANA_TOP - 0.85, 0.44]],
    (t) => 0.032 - t * 0.01,
    5, 4, { colorAt: (out) => out.set(0x6e8534) },
  );
  const bunch = [
    fruit(0, BANANA_TOP - 0.28, 0.46, 0.11, 0.09, 0x98ad3c, 5, 3),
    fruit(0, BANANA_TOP - 0.46, 0.48, 0.10, 0.085, 0xb8bd42, 5, 3),
    fruit(0, BANANA_TOP - 0.62, 0.46, 0.085, 0.08, 0xc9be46, 5, 3),
    // Iconic maroon-purple banana flower bud hanging at the tip.
    fruit(0, BANANA_TOP - 0.9, 0.44, 0.068, 0.145, 0x6b283c, 5, 3),
  ];
  return mergeGeometries([stem, stalk, ...bunch]);
}

function bananaLeaves() {
  const specs = [
    // Two fresh upright unfurled inner leaves.
    { len: 2.05, w: 0.56, lift: 1.08, droop: 0.55, yaw: 0.2, tint: 0xd9ec82 },
    { len: 2.2, w: 0.64, lift: 0.92, droop: 0.82, yaw: 2.6, tint: 0xcbe26e },
    // Four wide spreading mid-tier blades.
    { len: 2.7, w: 0.84, lift: 0.52, droop: 1.15, yaw: 1.15, tint: 0xffffff },
    { len: 2.6, w: 0.82, lift: 0.44, droop: 1.24, yaw: 3.7, tint: 0xf4f8df },
    { len: 2.8, w: 0.86, lift: 0.36, droop: 1.32, yaw: 4.95, tint: 0xecf3d4 },
    { len: 2.55, w: 0.8, lift: 0.3, droop: 1.38, yaw: 5.95, tint: 0xf0f4da },
    // Two slightly drooping older outer blades.
    { len: 2.4, w: 0.78, lift: 0.08, droop: 1.48, yaw: 1.9, tint: 0xcfd17e },
    { len: 2.35, w: 0.76, lift: -0.02, droop: 1.52, yaw: 4.3, tint: 0xc2c872 },
  ];
  const leaves = specs.map(({ len, w, lift, droop, yaw, tint }) => {
    const leaf = new THREE.PlaneGeometry(w, len, 2, 4).translate(0, len / 2, 0);
    const { position } = leaf.attributes;
    for (let v = 0; v < position.count; v++) {
      const t = position.getY(v) / len;
      const taper = Math.sin(Math.min(1, t * 1.12 + 0.08) * Math.PI) * 0.72 + 0.28;
      const x = position.getX(v) * taper;
      const angle = lift - t * droop;
      const y = BANANA_TOP + Math.sin((lift + angle) * 0.5) * t * len - Math.abs(x) * 0.28;
      const z = 0.08 + Math.cos((lift + angle) * 0.5) * t * len;
      position.setXYZ(v, x, y, z);
    }
    leaf.computeVertexNormals();
    return paintVertices(leaf.rotateY(yaw), tint);
  });
  return mergeGeometries(leaves);
}

export const foliageWind = { value: 1 };

const HIDE_EDGE_ON_CARDS = `
  vec3 cardFacing = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  diffuseColor.a *= smoothstep(0.12, 0.42, abs(dot(cardFacing, normalize(vViewPosition))));`;
const MATTE_LEAVES = 'reflectedLight.directSpecular = reflectedLight.indirectSpecular = vec3(0.0);';

function swaying(material, amount, uTime, { mode = 'height', pivot = [0, 0, 0], sss = 0.34 } = {}) {
  if (nodes) return nodes.swayingMaterial(material, { amount, mode, pivot, translucency: sss, time: uTime, wind: foliageWind });
  const [px, py, pz] = pivot;
  const isCards = mode === 'height';
  const weightExpr = mode === 'radial'
    ? `length(position.xz - vec2(${px.toFixed(2)}, ${pz.toFixed(2)}))`
    : `clamp(position.y - ${py.toFixed(2)}, 0.0, 12.0)`;
  const phaseY = mode === 'radial' ? `length(position.xz - vec2(${px.toFixed(2)}, ${pz.toFixed(2)})) * 0.65` : 'position.y * 0.38';
  const sway = `
        float swayDist = ${weightExpr};
        #ifdef USE_INSTANCING
          vec4 root = instanceMatrix[3];
        #else
          vec4 root = modelMatrix[3];
        #endif
        float phase = root.x * 0.13 + root.z * 0.19;
        float gust = sin(uTime * 1.25 + phase + ${phaseY});
        float flutter = sin(uTime * 3.1 + phase * 1.7 + position.x * 1.4 + position.z * 1.1) * 0.22;
        float amp = (gust + flutter) * ${amount.toFixed(4)} * swayDist * uWind;
        transformed.x += amp;
        transformed.z += amp * 0.45;
        transformed.y += sin(uTime * 1.9 + phase + position.x * 0.8) * ${(amount * 0.28).toFixed(4)} * swayDist * uWind;
        vLeafExposure = clamp(swayDist * 0.28, 0.25, 1.0);`;
  material.userData.sway = { sway, fade: isCards ? HIDE_EDGE_ON_CARDS : '', uTime, uWind: foliageWind };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWind = foliageWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying float vLeafExposure;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${sway}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLeafExposure;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if ( NUM_DIR_LIGHTS > 0 )
          float backLit = pow(max(dot(geometryViewDir, -directionalLights[0].direction), 1e-4), 2.5);
          float underside = gl_FrontFacing ? 0.05 : 0.11; // sunlight scattered through the crown keeps the shaded side green
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (vec3(1.1, 1.12, 0.4) * backLit * vLeafExposure * ${sss.toFixed(2)} + vec3(0.95, 1.08, 0.62) * underside);
        #endif
        ${isCards ? MATTE_LEAVES : ''}`);
    if (isCards) shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `${HIDE_EDGE_ON_CARDS}\n  #include <alphatest_fragment>`);
  };
  material.customProgramCacheKey = () => `sway:${mode}:${amount}:${py}:${sss}`;
  return material;
}

function groundedBarkMaterial(material) {
  if (nodes) return nodes.barkMaterial(material);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vBarkY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkY = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBarkY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rootAO = smoothstep(0.0, 1.25, vBarkY);
        diffuseColor.rgb *= mix(vec3(0.58, 0.64, 0.48), vec3(1.0), rootAO);`);
  };
  material.customProgramCacheKey = () => 'groundedBarkAO';
  return material;
}

export function createSpecies(uTime) {
  const leaf = { alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82, vertexColors: true };
  const barkMap = barkTexture();
  const barkNormal = normalMapFromCanvas(barkMap.image, 2.2);
  const bark = groundedBarkMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    normalMap: barkNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    vertexColors: true,
  }));
  const canopy = swaying(new THREE.MeshStandardMaterial({ map: leafTexture(), color: new THREE.Color(0.76, 0.72, 0.62), ...leaf }), 0.008, uTime, { mode: 'height', sss: 0.36 });
  const solid = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true });

  const frond = swaying(new THREE.MeshStandardMaterial({ map: frondTexture(), color: new THREE.Color(0.76, 0.72, 0.72), ...leaf }), 0.016, uTime, { mode: 'radial', pivot: PALM_TOP, sss: 0.42 });
  const paintedBark = groundedBarkMaterial(new THREE.MeshStandardMaterial({
    map: barkMap, color: new THREE.Color(5.6, 7.2, 9.8), normalMap: barkNormal, vertexColors: true, roughness: 0.92,
  }));
  const banana = swaying(new THREE.MeshStandardMaterial({
    map: bananaTexture(), alphaTest: 0.42, vertexColors: true, roughness: 0.46, side: THREE.DoubleSide,
  }), 0.032, uTime, { mode: 'radial', pivot: [0, BANANA_TOP, 0], sss: 0.52 });
  const bananaStemMat = groundedBarkMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }));

  [bark, canopy, solid, frond, paintedBark, banana, bananaStemMat].forEach((m) => { m.userData.shared = true; });
  return {
    tree: shadeTree(canopy, bark, solid),
    jackfruit: jackfruitTree(canopy, paintedBark),
    mango: mangoTree(canopy, paintedBark),
    palm: coconutPalm(frond, paintedBark, solid),
    shrub: {
      near: [[canopyGeometry(SHRUB_LOBES, 7, { core: 0.44, top: 1.16, seed: 311 }), canopy, true]],
      far: [],
      tints: [0x7c9c46, 0x66883c, 0x90a850, 0x587934, 0x829548],
      farTint: 1,
    },
    banana: {
      near: [[bananaLeaves(), banana, true], [bananaStem(), bananaStemMat, false]],
      far: [],
      tints: [0x6b9432, 0x7ca23c, 0x5d842c],
      farTint: 1,
    },
  };
}

function groupByChunk(plants, formOf, size) {
  const chunks = new Map();
  plants.forEach((plant) => {
    const cx = Math.floor(plant.x / size);
    const cz = Math.floor(plant.z / size);
    const form = formOf(plant.species);
    const key = `${form},${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, { form, x: (cx + 0.5) * size, z: (cz + 0.5) * size, plants: [] });
    chunks.get(key).plants.push(plant);
  });
  return [...chunks.values()];
}

const PLAIN = [1, 1];

function buildChunk(scene, culler, species, chunk, level) {
  const isFar = level === 'far';
  // Mixed order, so drawing only the first half still leaves an even spread.
  if (isFar) chunk.plants.sort((a, b) => hash(a.z, a.x) - hash(b.z, b.x));
  const dummy = new THREE.Object3D();
  const matrices = chunk.plants.map((plant) => {
    const { x, z, scale } = plant;
    const [wide, tall] = isFar ? species[plant.species].farSpread : PLAIN;
    dummy.position.set(x, heightAt(x, z), z);
    dummy.rotation.y = hash(x, z) * Math.PI * 2;
    dummy.scale.set(scale * wide, scale * tall * (0.82 + hash(z, x) * 0.42), scale * wide);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  });
  const instanceScales = Float32Array.from(chunk.plants, (plant) => {
    const [wide, tall] = isFar ? species[plant.species].farSpread : PLAIN;
    return plant.scale * Math.max(wide, tall * (0.82 + hash(plant.z, plant.x) * 0.42));
  });
  const color = new THREE.Color();
  const tintOf = (plant) => {
    const { tints, farTint } = species[plant.species];
    return color.set(tints[Math.floor(hash(plant.z, plant.x + 7) * tints.length)]).multiplyScalar(isFar ? farTint : 1);
  };
  species[chunk.form][level].forEach(([geometry, material, tinted]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.userData.instanceScales = instanceScales;
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      if (tinted) mesh.setColorAt(i, tintOf(chunk.plants[i]));
    });
    mesh.castShadow = !isFar && chunk.form !== 'shrub' && chunk.form !== 'banana';
    mesh.receiveShadow = !isFar && !tinted;
    mesh.computeBoundingSphere();
    if (isFar) mesh.userData.all = mesh.count;
    drawAsLeaves(mesh);
    scene.add(mesh);
    culler.add(mesh, chunk.x, chunk.z, isFar ? NEAR : 0, isFar ? FAR : NEAR);
  });
}

const TRUNK_ROOM = { palm: 0.9, tree: 1.7, jackfruit: 1.5, mango: 2.1 };
const GROWTH = { palm: 0.95, tree: 0.88, jackfruit: 0.9, mango: 0.95 };
const toPlant = ([x, z, size, kind]) => ({ x, z, scale: size * GROWTH[SPECIES[kind]], species: SPECIES[kind] });
const clearOfRoads = ({ x, z, species }) => roadClearance(x, z) > TRUNK_ROOM[species];

function bananaClumps(buildings, colliders) {
  return buildings.filter((house) => house.seed > 0.4).flatMap((house) => {
    const at = localFrame(house.x, house.z, house.yaw);
    const side = house.seed > 0.7 ? 1 : -1;
    return [0, 1, 2, 3].map((i) => {
      const [x, z] = at(side * (house.width / 2 + 1.6 + (i % 2) * 1.2), (hash(house.x, i) - 0.5) * house.depth);
      return { x, z, scale: 0.9 + hash(house.z, i) * 0.6, species: 'banana' };
    });
  }).filter(({ x, z }) => roadClearance(x, z) > 0.8 && !colliders.blocks(x, z, 0.4));
}

const isOvergrown = (x, z) => inPocket(x, z) || closestOnLine(x, z, geo.yardWall).distance < 14;
const HEDGE_STEP = 2.2;
const HEDGE_OFFSET = 2.4;
function laneHedges(key, colliders) {
  return lanesInTile(key).filter(({ lane }) => lane.width < 5.7).flatMap(({ lane, points }) => (
    frames(resample(points, HEDGE_STEP)).flatMap(({ x, z, rx, rz }) => [-1, 1].map((side) => {
      const reach = side * (lane.width / 2 + HEDGE_OFFSET + hash(z, x + side) * 0.7);
      return { x: x + rx * reach, z: z + rz * reach, scale: 0.6 + hash(x, z + side) * 0.5, species: 'shrub' };
    }))
  )).filter(({ x, z }) => isOvergrown(x, z) && !insidePolygon(x, z, geo.roadside.forecourt) && hash(x + 3, z) > 0.22 && Math.hypot(x - HOME.x, z - HOME.z) > 8.5
    && roadClearance(x, z) > 1.9 && !colliders.blocks(x, z, 0.5));
}

function homeGarden() {
  const at = localFrame(HOME.x, HOME.z, HOME.yaw);
  return [[6.9, -7], [7.4, -9], [6.8, -11.5], [7.6, -13.5]].map(([across, along], i) => {
    const [x, z] = at(across, along);
    return { x, z, scale: 0.85 + i * 0.12, species: 'banana' };
  });
}

function* buildLevel(scene, { culler, species }, plants, level, size = CHUNK) {
  const formOf = (name) => (level === 'far' && species[name].farForm) || name;
  for (const chunk of groupByChunk(plants, formOf, size)) {
    buildChunk(scene, culler, species, chunk, level);
    yield;
  }
}

/** `nearby` can hand over to detailed trees piece by piece. `faraway` has half the trees and one mesh for each kind. */
export function* buildDistantTrees(nearby, faraway, context, trees) {
  const plants = trees.map(toPlant).filter(clearOfRoads);
  yield* buildLevel(nearby, context, plants, 'far');
  yield* buildLevel(faraway, context, plants.filter(({ x, z }) => hash(z, x) < 0.5), 'far', TILE);
}

export function* buildNearPlants(scene, context, { key, trees, buildings }) {
  const { colliders } = context;
  const rooted = trees.map(toPlant).filter((plant) => clearOfRoads(plant) && !colliders.blocks(plant.x, plant.z, TRUNK_ROOM[plant.species]));
  const garden = tileKey(HOME.x, HOME.z) === key ? homeGarden() : [];
  yield;
  yield* buildLevel(scene, context, [...rooted, ...bananaClumps(buildings, colliders), ...laneHedges(key, colliders), ...garden], 'near');
  rooted.forEach(({ x, z }) => colliders.add({ x, z, hw: 0.22, hd: 0.22 }));
}
