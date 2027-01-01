import * as THREE from 'three';
import { heightAt } from '../world/mapData.js';
import { drawAsLeaves } from '../render/leaves.js';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { addMerged, hash } from '../geometry/shapes.js';
import { createSignTexture } from '../render/textures.js';
import { createTexture } from './materials.js';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
const unitSphere = new THREE.SphereGeometry(0.5, 14, 10);

function graniteTexture() {
  return createTexture(256, 256, (ctx, random) => {
    ctx.fillStyle = '#4e4c49';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 8; row++) {
      const y = row * 32;
      const offset = (row % 2) * 32;
      for (let col = -1; col < 5; col++) {
        const tone = 82 + Math.floor(random() * 34);
        ctx.fillStyle = `rgb(${tone},${tone - 2},${tone - 5})`;
        ctx.fillRect(col * 64 + offset + 2, y + 2, 60, 28);
        ctx.fillStyle = `rgba(255,250,240,${0.04 + random() * 0.06})`;
        ctx.fillRect(col * 64 + offset + 2, y + 2, 60, 4);
      }
    }
    for (let i = 0; i < 1800; i++) {
      const v = 50 + Math.floor(random() * 75);
      ctx.fillStyle = `rgba(${v},${v},${v - 2},0.22)`;
      ctx.fillRect(random() * 256, random() * 256, 2, 2);
    }
  });
}

function thatchTexture() {
  return createTexture(256, 256, (ctx, random) => {
    ctx.fillStyle = '#7e5a32';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      ctx.fillStyle = 'rgba(54,36,16,0.42)';
      ctx.fillRect(0, y, 256, 3);
      for (let x = 0; x < 256; x += 4) {
        const r = 132 + Math.floor(random() * 58);
        const g = 96 + Math.floor(random() * 44);
        const b = 46 + Math.floor(random() * 26);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x, y + 2, 3, 14 + Math.floor(random() * 4));
      }
    }
  });
}

function sandTexture() {
  return createTexture(256, 256, (ctx, random) => {
    ctx.fillStyle = '#d4b882';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3600; i++) {
      const warm = random();
      const r = 196 + Math.floor(warm * 38);
      const g = 166 + Math.floor(warm * 34);
      const b = 108 + Math.floor(warm * 30);
      ctx.fillStyle = `rgba(${r},${g},${b},0.32)`;
      ctx.fillRect(random() * 256, random() * 256, 2 + random() * 2, 2);
    }
  });
}

function keralaHipRoof(cx, baseY, cz, width, depth, rise, yaw, color) {
  const w = width / 2;
  const d = depth / 2;
  const alongWidth = width >= depth;
  const inset = Math.min(w, d) * 0.92;
  const ridge = alongWidth ? [[-w + inset, 0], [w - inset, 0]] : [[0, -d + inset], [0, d - inset]];
  const corner = { a: [-w, 0, -d], b: [w, 0, -d], c: [w, 0, d], e: [-w, 0, d] };
  const [p, q] = ridge.map(([rx, rz]) => [rx, rise, rz]);
  const faces = alongWidth
    ? [[corner.e, corner.c, q, p], [corner.b, corner.a, p, q], [corner.a, corner.e, p], [corner.c, corner.b, q]]
    : [[corner.a, corner.e, q, p], [corner.c, corner.b, p, q], [corner.b, corner.a, p], [corner.e, corner.c, q]];
  const positions = [];
  const uvs = [];
  const scale = 2.6;
  faces.forEach((face) => {
    const [o, e] = face;
    const len = Math.hypot(e[0] - o[0], e[2] - o[2]) || 1;
    const ux = (e[0] - o[0]) / len;
    const uz = (e[2] - o[2]) / len;
    const tris = face.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    tris.forEach((i) => {
      const [px, py, pz] = face[i];
      const run = (px - o[0]) * ux + (pz - o[2]) * uz;
      const out = Math.hypot(px - o[0] - ux * run, pz - o[2] - uz * run);
      positions.push(px, py, pz);
      uvs.push(run / scale, Math.hypot(out, py) / scale);
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const tint = new THREE.Color(color).toArray();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(positions.map((_, i) => tint[i % 3]), 3));
  geo.rotateY(yaw).translate(cx, baseY, cz);
  geo.computeVertexNormals();
  return geo;
}

const templePalettes = new WeakMap();

function createTemplePalette(materials, animatables) {
  if (templePalettes.has(materials)) return templePalettes.get(materials);
  const graniteMap = graniteTexture();
  graniteMap.repeat.set(2, 1.5);
  const thatchMap = thatchTexture();
  thatchMap.repeat.set(3, 2);
  const sandMap = sandTexture();
  sandMap.repeat.set(4, 4);

  const granite = new THREE.MeshStandardMaterial({ map: graniteMap, roughness: 0.9, metalness: 0.05 });
  const thatch = new THREE.MeshStandardMaterial({ map: thatchMap, roughness: 0.95, side: THREE.DoubleSide, vertexColors: true });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a841, roughness: 0.28, metalness: 0.85, envMapIntensity: 1.5 });
  const teak = new THREE.MeshStandardMaterial({ color: 0x4f2e18, roughness: 0.72, metalness: 0.04 });
  const blackStone = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.28, metalness: 0.12 });
  const sand = new THREE.MeshStandardMaterial({ map: sandMap, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const festivalGlow = new THREE.MeshStandardMaterial({ color: 0xfff0b2, emissive: 0xffcb6e, emissiveIntensity: 1.4, roughness: 0.3 });

  const palette = {
    granite,
    thatch,
    brass,
    teak,
    blackStone,
    sand,
    festivalGlow,
    tile: materials.roofs.tile,
    plaster: materials.plaster,
    paint: materials.paint,
    metal: materials.metal,
  };
  templePalettes.set(materials, palette);
  return palette;
}

function addSignBoard(scene, animatables, culler, { title, sub, bg, fg, accent, x, y, z, yaw, width, height, twoSided = false }) {
  const map = createSignTexture({ bg, fg, accent, title, sub, w: 1024, h: 256 });
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.48,
  });
  animatables.signMats.add(mat);
  const sides = twoSided ? [0, Math.PI] : [0];
  sides.forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw + turn;
    scene.add(mesh);
    culler.add(mesh, x, z, 0, 520);
  });
}

function makePlacer(batches, cx, base, cz, yaw) {
  const at = localFrame(cx, cz, yaw);
  return (key, across, y, along, w, h, d, color = 0xffffff, extraYaw = 0, tilt = 0) => {
    const [px, pz] = at(across, along);
    batches[key].place(px, base + y, pz, w, h, d, yaw + extraYaw, color, tilt);
    return [px, pz];
  };
}

function buildDeepastambham(put, cx, cz, base, across, along, palette, tiers = 7, height = 7.4) {
  const [px, pz] = put('granite', across, 0.45, along, 2.0, 0.9, 2.0, 0xbab4ab);
  put('granite', across, 1.02, along, 1.5, 0.28, 1.5, 0xc9c3b8);
  put('brass', across, 1.15 + (height - 1.15) / 2, along, 0.26, height - 1.15, 0.26, 0xdfa93f);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 1.65 + t * (height - 2.35);
    const dia = 1.55 - t * 0.85;
    put('brass', across, y, along, dia, 0.12, dia, 0xd8a23a);
    const bulbs = i < 4 ? 8 : 6;
    for (let b = 0; b < bulbs; b++) {
      const a = (b / bulbs) * Math.PI * 2 + i * 0.35;
      put('glow', across + Math.cos(a) * (dia * 0.47), y + 0.11, along + Math.sin(a) * (dia * 0.47), 0.11, 0.16, 0.11, 0xffd27a);
    }
  }
  put('brass', across, height + 0.25, along, 0.48, 0.52, 0.48, 0xf2c95c);
  put('brass', across, height + 0.68, along, 0.2, 0.45, 0.2, 0xf7d773);
  return { x: px, z: pz, base, palette };
}

function buildBalaKshetram(put, tileRoofs, cx, base, cz, yaw, across, along) {
  const at = localFrame(cx, cz, yaw);
  const [sx, sz] = at(across, along);
  // Moulded granite adhishthanam base
  put('granite', across, 0.45, along, 10.6, 0.9, 10.6, 0xb8b2a8);
  put('granite', across, 0.95, along, 9.8, 0.2, 9.8, 0xc8c2b7);
  // Lower whitewashed sanctum (garbhagriha)
  put('plaster', across, 2.75, along, 8.2, 3.4, 8.2, 0xf5efe0);
  put('paint', across, 1.4, along, 8.32, 0.65, 8.32, 0x9b3e28);
  put('teak', across, 2.75, along, 8.42, 0.16, 8.42, 0x5c361e);
  // Sacred wooden doorframe & sopanam steps facing temple plaza (+Z local)
  put('teak', across, 2.25, along + 4.18, 1.9, 2.5, 0.18, 0x452614);
  put('brass', across, 2.25, along + 4.28, 1.5, 2.1, 0.06, 0xcfa03b);
  for (let s = 0; s < 3; s++) {
    put('granite', across, 0.16 + s * 0.28, along + 5.75 - s * 0.45, 2.4, 0.28, 0.55, 0xc2bcb0);
  }
  [-1.25, 1.25].forEach((side) => put('brass', across + side, 0.65, along + 5.2, 0.16, 1.0, 1.35, 0xb98a2e));

  // Decorative vilakkumadam lamp bands around sanctum walls
  [-4.22, 4.22].forEach((faceZ) => {
    for (let lx = -3.4; lx <= 3.4; lx += 0.85) {
      put('teak', across + lx, 2.45, along + faceZ, 0.1, 1.15, 0.14, 0x4d2b16);
      put('glow', across + lx, 2.35, along + faceZ + Math.sign(faceZ) * 0.09, 0.1, 0.12, 0.1, 0xffd073);
    }
  });
  [-4.22, 4.22].forEach((faceX) => {
    for (let lz = -3.4; lz <= 3.4; lz += 0.85) {
      put('teak', across + faceX, 2.45, along + lz, 0.14, 1.15, 0.1, 0x4d2b16);
      put('glow', across + faceX + Math.sign(faceX) * 0.09, 2.35, along + lz, 0.1, 0.12, 0.1, 0xffd073);
    }
  });

  // Lower tier Mangalore tile hip roof
  tileRoofs.push(keralaHipRoof(sx, base + 4.35, sz, 11.4, 11.4, 2.4, yaw, 0xa8482f));
  put('teak', across, 4.3, along, 11.5, 0.18, 11.5, 0x52301b);

  // Upper tier (dwitala) shrine & roof
  put('plaster', across, 6.25, along, 4.8, 2.1, 4.8, 0xf2ead6);
  put('paint', across, 6.1, along, 4.92, 1.2, 4.92, 0x8f3422);
  tileRoofs.push(keralaHipRoof(sx, base + 7.25, sz, 7.2, 7.2, 2.2, yaw, 0x993e28));
  // Brass kalasham finials
  put('brass', across, 9.65, along, 0.42, 0.72, 0.42, 0xf0c75a);
  put('brass', across, 10.22, along, 0.18, 0.55, 0.18, 0xf8dc80);

  // Front Namaskara Mandapam
  put('granite', across, 0.35, along + 7.8, 4.8, 0.7, 4.2, 0xbcb6ab);
  [-1.85, 1.85].forEach((px) => [-1.6, 1.6].forEach((pz) => {
    put('teak', across + px, 1.95, along + 7.8 + pz, 0.24, 2.6, 0.24, 0x52301b);
  }));
  const [mx, mz] = at(across, along + 7.8);
  tileRoofs.push(keralaHipRoof(mx, base + 3.25, mz, 5.8, 5.2, 1.5, yaw, 0xa8482f));
  put('brass', across, 4.95, along + 7.8, 0.32, 0.48, 0.32, 0xf0c75a);
  return { x: sx, z: sz, hw: 5.5, hd: 7.4, r: yaw };
}

function buildSwayambhooEnclosure(put, thatchRoofs, cx, base, cz, yaw) {
  const at = localFrame(cx, cz, yaw);
  // Wide stepped granite platform in open sandbank (no permanent walls/roof per tradition)
  put('granite', 0, 0.3, 0, 18.0, 0.6, 18.0, 0xbab4aa);
  put('granite', 0, 0.72, 0, 16.0, 0.3, 16.0, 0xcac4b8);
  put('sand', 0, 0.89, 0, 14.2, 0.04, 14.2, 0xe3cb9d);

  // Low granite perimeter wall with open entries on 4 sides
  [-7.4, 7.4].forEach((edge) => {
    [-4.6, 4.6].forEach((seg) => {
      put('granite', seg, 1.32, edge, 5.2, 0.92, 0.55, 0x9b958b);
      put('granite', edge, 1.32, seg, 0.55, 0.92, 5.2, 0x9b958b);
      put('glow', seg, 1.85, edge, 0.14, 0.14, 0.14, 0xffd073);
      put('glow', edge, 1.85, seg, 0.14, 0.14, 0.14, 0xffd073);
    });
  });

  // Inner granite sanctum curb around the open-air Swayambhoo Shivalinga
  put('granite', 0, 1.12, 0, 4.2, 0.44, 4.2, 0x8e887f);
  // Circular peedam & tall black-granite Swayambhoo Shivalinga
  put('blackStone', 0, 1.56, 0, 2.0, 0.45, 2.0, 0x222325);
  put('blackStone', 0, 2.05, 0, 0.86, 0.72, 0.86, 0x1a1b1d);
  put('roundStone', 0, 2.42, 0, 0.86, 0.6, 0.86, 0x1a1b1d);
  // Garland / golden crescent accent on linga
  put('brass', 0, 2.15, 0, 0.94, 0.08, 0.94, 0xd8a83c);
  // Abhishekam pranala spout (canonical north/-Z side)
  put('blackStone', 0, 1.52, -1.35, 0.34, 0.22, 1.0, 0x26282b);
  // Nandi bull silhouette on low plinth facing west toward the east-facing Shivalinga (+X local)
  put('granite', 4.1, 1.12, 0, 2.1, 0.42, 1.5, 0x9b958b);
  put('blackStone', 4.1, 1.58, 0, 1.25, 0.56, 0.76, 0x26282b);
  put('blackStone', 3.6, 1.92, 0, 0.52, 0.42, 0.42, 0x26282b);

  // Temporary wooden pillared thatched pavilion (authentic Maha Shivaratri pandal)
  [-5.6, 5.6].forEach((px) => [-5.6, 0, 5.6].forEach((pz) => {
    put('teak', px, 3.05, pz, 0.28, 4.35, 0.28, 0x5c371d);
    put('paint', px, 1.4, pz, 0.33, 1.0, 0.33, 0xb82e24);
  }));
  [-5.6, 5.6].forEach((px) => put('teak', px, 5.2, 0, 0.26, 0.26, 12.2, 0x4d2c16));
  [-5.6, 0, 5.6].forEach((pz) => put('teak', 0, 5.2, pz, 12.2, 0.26, 0.26, 0x4d2c16));
  // Red/gold ceremonial valance (thoranam) strip
  [-6.2, 6.2].forEach((edge) => {
    put('paint', 0, 4.98, edge, 12.8, 0.34, 0.08, 0xb82924);
    put('brass', 0, 4.78, edge, 12.8, 0.09, 0.1, 0xe8bd4a);
    put('paint', edge, 4.98, 0, 0.08, 0.34, 12.8, 0xb82924);
    put('brass', edge, 4.78, 0, 0.1, 0.09, 12.8, 0xe8bd4a);
  });
  const [rx, rz] = at(0, 0);
  thatchRoofs.push(keralaHipRoof(rx, base + 5.22, rz, 14.4, 14.4, 3.1, yaw, 0xe0c089));
  // Festive hanging brass bells/lamps inside corners
  [-4.4, 4.4].forEach((bx) => [-4.4, 4.4].forEach((bz) => {
    put('glow', bx, 4.55, bz, 0.18, 0.22, 0.18, 0xffd27a);
  }));
  return { x: rx, z: rz, hw: 7.4, hd: 7.4, r: yaw };
}

function buildBalitharpanamMandapams(put, tileRoofs, cx, base, cz, yaw) {
  const at = localFrame(cx, cz, yaw);
  const items = [];
  [-18, -9, 9, 18].forEach((along) => {
    const across = -22;
    put('granite', across, 0.28, along, 6.0, 0.56, 7.2, 0xaba49a);
    [-2.5, 2.5].forEach((dx) => [-3.1, 3.1].forEach((dz) => {
      put('teak', across + dx, 1.9, along + dz, 0.22, 2.75, 0.22, 0x5c361c);
    }));
    put('paint', across, 3.3, along, 5.4, 0.22, 6.6, 0xf2ebe0);
    const [mx, mz] = at(across, along);
    tileRoofs.push(keralaHipRoof(mx, base + 3.4, mz, 7.0, 8.2, 1.55, yaw, 0x9c4832));
    put('glow', across, 2.9, along, 0.2, 0.18, 0.2, 0xffd27a);
    items.push({ x: mx, z: mz, hw: 2.8, hd: 3.4, r: yaw });
  });
  return items;
}

function buildGhats(put) {
  // Stepped granite ghats descending gently toward Periyar river (-X side of temple complex)
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const across = -26.5 - i * 0.95;
    const y = 0.35 - i * 0.18;
    put('granite', across, y, 0, 1.05, 0.55, 52, i % 2 === 0 ? 0xa39c93 : 0x948d84);
  }
  [-26.2, 0, 26.2].forEach((along) => {
    put('granite', -30.5, 0.15, along, 10.0, 0.9, 0.65, 0xb6afa5);
    put('brass', -26.5, 1.05, along, 0.34, 1.15, 0.34, 0xd8a63c);
    put('glow', -26.5, 1.72, along, 0.24, 0.28, 0.24, 0xffd680);
  });
}

function buildEntranceArch(scene, animatables, culler, colliders, put, tileRoofs, cx, base, cz, yaw, across, along) {
  const at = localFrame(cx, cz, yaw);
  const span = 8.4;
  [-span / 2, span / 2].forEach((dx) => {
    const [px, pz] = put('plaster', across + dx, 2.9, along, 1.6, 5.8, 1.6, 0xf2e8d4);
    put('granite', across + dx, 0.55, along, 1.85, 1.1, 1.85, 0x9e978e);
    put('paint', across + dx, 5.55, along, 1.9, 0.36, 1.9, 0x9c3a25);
    colliders.add({ x: px, z: pz, hw: 0.95, hd: 0.95, r: yaw });
  });
  // Elevated lintel & Kerala tiled archway crown (leaving clear drivable/walkable gap underneath)
  put('plaster', across, 5.85, along, span + 2.2, 1.6, 1.7, 0xf4ead6);
  put('paint', across, 5.15, along, span + 2.0, 0.32, 1.82, 0x9c3a25);
  const [ax, az] = at(across, along);
  tileRoofs.push(keralaHipRoof(ax, base + 6.65, az, span + 3.6, 3.2, 1.35, yaw, 0xa8482f));
  [-2.6, 0, 2.6].forEach((dx) => put('brass', across + dx, dx === 0 ? 8.45 : 8.15, along, 0.34, dx === 0 ? 0.8 : 0.55, 0.34, 0xf2c857));
  addSignBoard(scene, animatables, culler, {
    title: 'ALUVA MAHADEVA TEMPLE',
    sub: 'ആലുവ മഹാദേവ ക്ഷേത്രം · മണപ്പുറം',
    bg: '#7f1d1d',
    fg: '#fef3c7',
    accent: '#fbbf24',
    x: ax,
    y: base + 5.9,
    z: az,
    yaw,
    width: 7.4,
    height: 1.5,
    twoSided: true,
  });
}

function buildSacredBanyan(scene, culler, put, cx, base, cz, yaw, across, along, species) {
  const at = localFrame(cx, cz, yaw);
  const [bx, bz] = at(across, along);
  // Elevated octagonal/square whitewashed Aalthara platform
  put('granite', across, 0.32, along, 6.8, 0.64, 6.8, 0xa39d94);
  put('plaster', across, 0.78, along, 6.2, 0.48, 6.2, 0xf2ecdf);
  put('paint', across, 1.02, along, 6.55, 0.14, 6.55, 0x9c3d28);
  put('sand', across, 0.84, along, 5.2, 0.12, 5.2, 0x5c4a36);
  // Thick twisting trunk + spreading prop roots
  put('teak', across, 3.2, along, 1.35, 5.0, 1.35, 0x6b5c49);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    put('teak', across + Math.cos(a) * 1.4, 2.2, along + Math.sin(a) * 1.4, 0.18, 3.2, 0.18, 0x766752);
  }
  // Use repo foliage canopy if available, else lush layered spheres
  if (species?.tree?.near) {
    const treeGroup = new THREE.Group();
    treeGroup.position.set(bx, base + 1.0, bz);
    treeGroup.scale.set(1.75, 1.35, 1.75);
    species.tree.near.forEach(([geometry, material]) => {
      const m = new THREE.InstancedMesh(geometry, material, 1); // the leaf shader only works on instances
      m.setMatrixAt(0, treeGroup.matrix.identity());
      m.castShadow = true;
      m.receiveShadow = true;
      treeGroup.add(drawAsLeaves(m));
    });
    scene.add(treeGroup);
    culler.add(treeGroup, bx, bz, 0, 900);
  } else {
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b6e2e, roughness: 0.9 });
    [[0, 6.5, 0, 5.2], [-2.5, 5.8, 1.4, 3.8], [2.4, 5.9, -1.2, 3.9], [0.8, 6.2, 2.2, 3.6]].forEach(([dx, dy, dz, r]) => {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), leafMat);
      crown.scale.y = 0.62;
      crown.position.set(bx + dx, base + dy, bz + dz);
      crown.castShadow = true;
      scene.add(crown);
      culler.add(crown, bx, bz, 0, 900);
    });
  }
  return { x: bx, z: bz, hw: 3.4, hd: 3.4, r: yaw };
}

export function buildMahadevaTemple(scene, context, spot) {
  const { animatables, colliders, culler, materials, species } = context;
  const { x: cx, z: cz, yaw = 0.15 } = spot;
  const base = heightAt(cx, cz);
  const palette = createTemplePalette(materials, animatables);

  const batches = {
    granite: createBatch(unitBox, palette.granite, { castShadow: true, far: 1400 }),
    plaster: createBatch(unitBox, palette.plaster, { castShadow: true, far: 1400 }),
    paint: createBatch(unitBox, palette.paint, { castShadow: true, far: 1200 }),
    teak: createBatch(unitBox, palette.teak, { castShadow: true, far: 1100 }),
    brass: createBatch(unitCyl, palette.brass, { castShadow: true, far: 1100 }),
    blackStone: createBatch(unitCyl, palette.blackStone, { castShadow: true, far: 900 }),
    roundStone: createBatch(unitSphere, palette.blackStone, { castShadow: true, far: 900 }),
    sand: createBatch(unitBox, palette.sand, { far: 1200 }),
    glow: createBatch(unitSphere, palette.festivalGlow, { far: 1000 }),
  };
  const put = makePlacer(batches, cx, base, cz, yaw);
  const tileRoofs = [];
  const thatchRoofs = [];

  // Main courtyard sandbank apron
  put('sand', -2, 0.04, 0, 48, 0.08, 58, 0xe8d0a0);

  // Open-air Swayambhoo Shivalinga & temporary thatched pavilion
  colliders.add(buildSwayambhooEnclosure(put, thatchRoofs, cx, base, cz, yaw));

  // Bala Kshetram shrine with authentic two-tier Kerala Mangalore-tile roof
  colliders.add(buildBalaKshetram(put, tileRoofs, cx, base, cz, yaw, 14, -14));

  // Ornate brass Deepastambham lamp tower & gilded Kodimaram flagstaff
  const deepam = buildDeepastambham(put, cx, cz, base, 0, 12.2, palette, 9, 8.2);
  colliders.add({ x: deepam.x, z: deepam.z, hw: 1.1, hd: 1.1 });
  const [kx, kz] = put('brass', 14, 6.4, -2.2, 0.3, 12.8, 0.3, 0xe4b342);
  put('granite', 14, 0.55, -2.2, 1.4, 1.1, 1.4, 0xbab4aa);
  put('brass', 14, 12.9, -2.2, 0.72, 0.25, 0.72, 0xf2c95c);
  colliders.add({ x: kx, z: kz, hw: 0.8, hd: 0.8 });

  // Stepped granite ghats descending to Periyar water
  buildGhats(put);

  // Balitharpanam mandapams along river bank
  buildBalitharpanamMandapams(put, tileRoofs, cx, base, cz, yaw).forEach((box) => colliders.add(box));

  // Sacred banyan / peepal Aalthara platform
  colliders.add(buildSacredBanyan(scene, culler, put, cx, base, cz, yaw, -11, 19, species));

  // Entrance arch with Malayalam/English signboard (pillars only in colliders)
  buildEntranceArch(scene, animatables, culler, colliders, put, tileRoofs, cx, base, cz, yaw, 4, 29);

  // Maha Shivaratri festival lamp posts around Manappuram promenade
  for (let along = -24; along <= 24; along += 8) {
    put('teak', 21, 2.2, along, 0.16, 4.4, 0.16, 0x3b4044);
    put('brass', 21, 4.45, along, 0.65, 0.1, 0.12, 0xd8a63c);
    put('glow', 21, 4.62, along, 0.26, 0.26, 0.26, 0xffe092);
  }

  Object.values(batches).forEach((batch) => batch.build(scene, culler));
  const tileMesh = addMerged(scene, tileRoofs, palette.tile, { castShadow: true });
  if (tileMesh) culler.add(tileMesh, cx, cz, 0, 1400);
  const thatchMesh = addMerged(scene, thatchRoofs, palette.thatch, { castShadow: true });
  if (thatchMesh) culler.add(thatchMesh, cx, cz, 0, 1400);
}

export function buildManappuramProps(scene, context, sandbanks = []) {
  const { animatables, culler, materials } = context;
  const palette = createTemplePalette(materials, animatables);
  const poles = createBatch(unitCyl, materials.metal, { castShadow: true, far: 1200 });
  const glows = createBatch(unitSphere, palette.festivalGlow, { far: 1000 });
  const benches = createBatch(unitBox, palette.granite, { far: 700 });

  sandbanks.forEach((poly) => {
    if (!Array.isArray(poly) || poly.length < 3) return;
    const step = Math.max(1, Math.floor(poly.length / 10));
    for (let i = 0; i < poly.length; i += step) {
      const [px, pz] = poly[i];
      const y = heightAt(px, pz);
      if (y < -0.5) continue;
      poles.place(px, y + 2.6, pz, 0.16, 5.2, 0.16, 0, 0x4b5258);
      glows.place(px, y + 5.35, pz, 0.34, 0.34, 0.34, 0, 0xffe296);
      if (hash(px, pz) > 0.55) {
        benches.place(px + 1.2, y + 0.32, pz + 0.8, 1.8, 0.45, 0.55, hash(pz, px) * Math.PI, 0xbab4a8);
      }
    }
  });
  [poles, glows, benches].forEach((b) => b.build(scene, culler));
}

export function buildAdvaitaAshram(scene, context, spot) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0 } = spot;
  const base = heightAt(cx, cz);
  const palette = createTemplePalette(materials, animatables);

  const batches = {
    plaster: createBatch(unitBox, palette.plaster, { castShadow: true, far: 1300 }),
    granite: createBatch(unitBox, palette.granite, { castShadow: true, far: 1300 }),
    paint: createBatch(unitBox, palette.paint, { castShadow: true, far: 1100 }),
    teak: createBatch(unitBox, palette.teak, { castShadow: true, far: 1000 }),
    col: createBatch(unitCyl, palette.plaster, { castShadow: true, far: 1100 }),
    brass: createBatch(unitCyl, palette.brass, { far: 900 }),
    glow: createBatch(unitSphere, palette.festivalGlow, { far: 900 }),
  };
  const put = makePlacer(batches, cx, base, cz, yaw);
  const tileRoofs = [];
  const at = localFrame(cx, cz, yaw);

  // Serene elevated plinth & stepped terrace facing Periyar river
  put('granite', 0, 0.38, 0, 22, 0.76, 15, 0xbab5aa);
  put('plaster', 0, 0.8, 0, 21.4, 0.14, 14.4, 0xede8dc);
  for (let s = 0; s < 4; s++) {
    put('granite', 0, 0.58 - s * 0.16, 8.2 + s * 0.65, 7.5, 0.24, 0.7, 0xc3beb2);
  }

  // Main whitewashed prayer hall & Guru's riverside pavilion
  put('plaster', 0, 3.1, -1.2, 16.4, 4.4, 9.6, 0xf6f3ea);
  put('paint', 0, 1.35, -1.2, 16.55, 0.6, 9.75, 0xc8a962);
  put('teak', 0, 2.35, 3.68, 2.4, 2.8, 0.16, 0x52311b);
  [-5.2, -2.6, 2.6, 5.2].forEach((wx) => {
    put('teak', wx, 2.85, 3.65, 1.35, 1.8, 0.16, 0x5a371f);
  });

  // Wide colonnaded front verandah facing river
  [-8.6, -5.7, -2.85, 0, 2.85, 5.7, 8.6].forEach((px) => {
    put('col', px, 2.85, 6.2, 0.44, 4.1, 0.44, 0xf7f4ec);
    put('paint', px, 1.0, 6.2, 0.58, 0.36, 0.58, 0xd8c38c);
  });
  put('plaster', 0, 4.95, 6.2, 18.6, 0.42, 0.5, 0xf7f4ec);
  put('paint', 0, 5.25, 6.2, 19.2, 0.16, 0.62, 0x9b3e28);

  // Two-tier Mangalore-tile hip roof over prayer hall + pediment
  tileRoofs.push(keralaHipRoof(cx, base + 5.3, cz, 21.8, 14.8, 3.1, yaw, 0x9c462e));
  tileRoofs.push(keralaHipRoof(cx, base + 8.15, cz, 7.6, 6.2, 1.9, yaw, 0x8d3a24));
  put('brass', 0, 10.25, 0, 0.34, 0.6, 0.34, 0xebbf4e);

  // Quiet lamps along verandah
  [-7.2, -4.3, 4.3, 7.2].forEach((lx) => put('glow', lx, 3.85, 6.0, 0.18, 0.22, 0.18, 0xffe096));

  // Signboard facing entrance road/river
  const [sx, sz] = at(0, 6.52);
  addSignBoard(scene, animatables, culler, {
    title: 'ADVAITA ASHRAM',
    sub: 'ആലുവ അദ്വൈതാശ്രമം · EST. 1913',
    bg: '#f8f5ec',
    fg: '#1e3a5f',
    accent: '#b45309',
    x: sx,
    y: base + 4.95,
    z: sz,
    yaw,
    width: 6.4,
    height: 1.35,
    twoSided: true,
  });

  // Low compound parapet flanking steps
  [-7.8, 7.8].forEach((cxOff) => {
    put('plaster', cxOff, 1.25, 7.2, 5.6, 0.9, 0.28, 0xf2eee4);
  });

  colliders.add({ x: cx, z: cz, hw: 9.8, hd: 6.8, r: yaw });

  Object.values(batches).forEach((batch) => batch.build(scene, culler));
  const roofMesh = addMerged(scene, tileRoofs, palette.tile, { castShadow: true });
  if (roofMesh) culler.add(roofMesh, cx, cz, 0, 1300);
}

export function buildManappuramFootbridge(scene, context, start, end) {
  const { animatables, colliders, culler, materials } = context;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const len = Math.hypot(dx, dz);
  if (len < 20) return;
  const cx = (start.x + end.x) / 2;
  const cz = (start.z + end.z) / 2;
  const yaw = Math.atan2(dx, dz);
  const deckY = Math.max(heightAt(start.x, start.z), heightAt(end.x, end.z), 0.2) + 4.6;
  const width = 6.4;

  const palette = createTemplePalette(materials, animatables);
  const deckBatch = createBatch(unitBox, materials.concrete, { castShadow: true, far: 1600 });
  const steelBatch = createBatch(unitBox, materials.metal, { castShadow: true, far: 1300 });
  const ballBatch = createBatch(unitSphere, materials.metal, { far: 1000 });
  const lampBatch = createBatch(unitSphere, palette.festivalGlow, { far: 1100 });
  const at = localFrame(cx, cz, yaw);

  // Main raised concrete deck
  deckBatch.place(cx, deckY, cz, width, 0.65, len, yaw, 0xe2e0da);
  // Subtle underside longitudinal girders
  [-2.2, 2.2].forEach((side) => {
    const [gx, gz] = at(side, 0);
    deckBatch.place(gx, deckY - 0.65, gz, 0.6, 0.75, len, yaw, 0xcac6be);
  });

  // Concrete piers down to riverbed (no 2D deck-blocking colliders)
  const spans = Math.max(3, Math.round(len / 28));
  for (let i = 1; i < spans; i++) {
    const along = (i / spans - 0.5) * len;
    [-2.0, 2.0].forEach((side) => {
      const [px, pz] = at(side, along);
      const bottom = Math.min(heightAt(px, pz) - 1.5, -1.5);
      const h = deckY - 0.8 - bottom;
      deckBatch.place(px, bottom + h / 2, pz, 0.95, h, 1.35, yaw, 0xbab6ae);
    });
    const [bx, bz] = at(0, along);
    deckBatch.place(bx, deckY - 1.15, bz, width + 0.2, 0.7, 1.4, yaw, 0xc8c4bc);
  }

  // Approach steps at both ends
  [-1, 1].forEach((endSign) => {
    const endY = heightAt(...at(0, endSign * (len / 2 + 1)));
    const drop = Math.max(1.2, deckY - endY);
    const steps = 10;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const [sx, sz] = at(0, endSign * (len / 2 + 0.5 + t * 9.5));
      const sy = deckY - t * drop;
      deckBatch.place(sx, sy - 0.2, sz, width, 0.4, 1.1, yaw, 0xd8d5ce);
    }
  });

  // Steel side railings + central divider with iconic steel ball finials & bridge lamps
  const railPosts = Math.floor(len / 4);
  [-width / 2 + 0.14, 0, width / 2 - 0.14].forEach((across, railIdx) => {
    const [rx, rz] = at(across, 0);
    const railH = railIdx === 1 ? 0.9 : 1.05;
    steelBatch.place(rx, deckY + railH, rz, 0.08, 0.08, len, yaw, 0x3b4956);
    steelBatch.place(rx, deckY + 0.58, rz, 0.06, 0.06, len, yaw, 0x4c5a67);
    if (railIdx !== 1) {
      colliders.add({ x: rx, z: rz, hw: 0.18, hd: len / 2, r: yaw });
    }
    for (let p = 0; p <= railPosts; p++) {
      const along = (p / railPosts - 0.5) * len;
      const [px, pz] = at(across, along);
      steelBatch.place(px, deckY + 0.3 + railH / 2, pz, 0.12, railH, 0.12, yaw, 0x36434f);
      ballBatch.place(px, deckY + 0.35 + railH + 0.14, pz, 0.2, 0.2, 0.2, 0, 0xc8d0d6);
      if (railIdx !== 1 && p % 4 === 0) {
        steelBatch.place(px, deckY + 2.35, pz, 0.1, 2.7, 0.1, yaw, 0x2c3640);
        lampBatch.place(px, deckY + 3.8, pz, 0.34, 0.34, 0.34, 0, 0xffe49c);
      }
    }
  });

  [deckBatch, steelBatch, ballBatch, lampBatch].forEach((b) => b.build(scene, culler));
}

