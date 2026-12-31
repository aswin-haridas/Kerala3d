import { weatheredPaint } from './materials.js';
import { flatten } from '../geometry/shapes.js';
import * as THREE from 'three';

let teeKayTex = null;
let rcmTex = null;

function createTeeKaySignTexture() {
  if (teeKayTex) return teeKayTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 210;
  const ctx = c.getContext('2d');
  ctx.scale(0.5, 0.5);
  const w = 1024;
  const h = 420;

  ctx.fillStyle = '#142a7c';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#d4b44a';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.font = 'bold 104px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#091442';
  ctx.fillText('TEE KAY STORES', w / 2 + 4, 102 + 4);
  ctx.fillStyle = '#f2d35a';
  ctx.fillText('TEE KAY STORES', w / 2, 102);

  ctx.fillStyle = '#f4c7c3';
  ctx.fillRect(280, 162, 464, 54);
  ctx.font = 'bold 30px Arial, Helvetica, sans-serif';
  ctx.fillStyle = '#142a7c';
  ctx.fillText('HOUSEHOLD ESSENTIALS', w / 2, 190);

  ctx.font = 'bold 29px Arial, Helvetica, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('GROCERIES, PLUMBING, HARDWARE, PLASTICS, STATIONERY etc...', w / 2, 266);

  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(0, 326, w, 94);

  ctx.font = 'bold 22px Arial, Helvetica, sans-serif';
  ctx.fillStyle = '#fef2f2';
  ctx.textAlign = 'left';
  ctx.fillText('Ambattukavu, Aluva', 36, 374);
  ctx.fillText('Ph: 9846 523 630', 310, 374);
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(615, 348, 195, 48);
  ctx.fillRect(826, 348, 162, 48);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 18px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OPEN ALL DAYS', 712, 373);
  ctx.fillText('HOME DELIVERY', 907, 373);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  teeKayTex = tex;
  return tex;
}

function createRcmPosterTexture() {
  if (rcmTex) return rcmTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e6e4dc';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#1e3a8a';
  ctx.font = 'bold 54px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RCM', 128, 92);
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(36, 118, 184, 10);
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText('WONDER', 128, 178);
  ctx.fillText('WORLD', 128, 214);
  ctx.fillStyle = '#4b7a38';
  ctx.beginPath();
  ctx.arc(128, 305, 58, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  rcmTex = tex;
  return tex;
}

export function buildHeroHouse(materials = null) {
  const root = new THREE.Group();
  root.name = 'hero-tee-kay-home';

  const mCream = weatheredPaint(0xf2efe7);
  const mWhiteBand = weatheredPaint(0xf7f6f2);
  const mSoffit = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.9, metalness: 0.0 });
  const mConcrete = new THREE.MeshStandardMaterial({ color: 0xa6a49d, roughness: 0.92, metalness: 0.02 });
  const mConcreteDark = new THREE.MeshStandardMaterial({ color: 0x76746e, roughness: 0.95, metalness: 0.02 });
  const mWeathered = weatheredPaint(0xdad7cf);
  const mShopPlinth = new THREE.MeshStandardMaterial({ color: 0x9b6e4a, roughness: 0.78, metalness: 0.02 });

  const mShutter = new THREE.MeshStandardMaterial({ color: 0x625e57, roughness: 0.56, metalness: 0.52 });
  const mShutterDark = new THREE.MeshStandardMaterial({ color: 0x45423d, roughness: 0.62, metalness: 0.55 });
  const mGateSilver = new THREE.MeshStandardMaterial({ color: 0x9ea4aa, roughness: 0.44, metalness: 0.62 });
  const mGateLight = new THREE.MeshStandardMaterial({ color: 0xb7bdc4, roughness: 0.38, metalness: 0.66 });
  const mGateDark = new THREE.MeshStandardMaterial({ color: 0x565c63, roughness: 0.5, metalness: 0.55 });

  const mTeak = new THREE.MeshStandardMaterial({ color: 0x5d3720, roughness: 0.62, metalness: 0.04 });
  const mTeakDark = new THREE.MeshStandardMaterial({ color: 0x412412, roughness: 0.68, metalness: 0.05 });
  const mGlass = new THREE.MeshStandardMaterial({
    color: 0x1a2832,
    roughness: 0.1,
    metalness: 0.18,
  });
  const mRoofSheet = new THREE.MeshStandardMaterial({ color: 0x3b3733, roughness: 0.55, metalness: 0.38 });
  const mSteel = new THREE.MeshStandardMaterial({ color: 0xc2c8ce, roughness: 0.32, metalness: 0.82 });
  const mDriveway = new THREE.MeshStandardMaterial({ color: 0x9e9a92, roughness: 0.92 });
  const mDrivewayAlt = new THREE.MeshStandardMaterial({ color: 0x8a867e, roughness: 0.94 });
  const mLamp = materials?.lampGlow ?? new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
  const mTerracotta = new THREE.MeshStandardMaterial({ color: 0xa65336, roughness: 0.84, metalness: 0.02 });
  const mLeaf = new THREE.MeshStandardMaterial({ color: 0x3c6b34, roughness: 0.78, metalness: 0.0 });
  const mBrass = new THREE.MeshStandardMaterial({ color: 0xc9a84c, roughness: 0.36, metalness: 0.75 });
  const mSolar = new THREE.MeshStandardMaterial({ color: 0x16273c, roughness: 0.18, metalness: 0.5 });

  const mSignBlueSide = new THREE.MeshStandardMaterial({ color: 0x142a7c, roughness: 0.5 });
  const mSignFront = new THREE.MeshStandardMaterial({
    map: createTeeKaySignTexture(),
    roughness: 0.42,
    metalness: 0.05,
  });
  const mRcmMat = new THREE.MeshStandardMaterial({
    map: createRcmPosterTexture(),
    roughness: 0.85,
  });
  const mTrunk = new THREE.MeshStandardMaterial({ color: 0x6f614d, roughness: 0.92 });

  const mNeighborWall = new THREE.MeshStandardMaterial({ color: 0xe6dac5, roughness: 0.88 });
  const mNeighborRoof = new THREE.MeshStandardMaterial({ color: 0x6b3a2e, roughness: 0.72 });
  const mNeighborFence = new THREE.MeshStandardMaterial({ color: 0x8d3428, roughness: 0.85 });

  const addBox = (w, h, d, mat, x, y, z, parent = root, shadow = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (shadow) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    parent.add(m);
    return m;
  };

  const addCyl = (rt, rb, h, seg, mat, x, y, z, parent = root, shadow = true) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z);
    if (shadow) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    parent.add(m);
    return m;
  };

  const addPotPlant = (x, y, z, scale = 1, parent = root) => {
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.scale.setScalar(scale);
    addCyl(0.18, 0.12, 0.28, 10, mTerracotta, 0, 0.14, 0, pg);
    addCyl(0.20, 0.19, 0.05, 10, mTerracotta, 0, 0.28, 0, pg, false);
    addCyl(0.16, 0.16, 0.03, 8, mConcreteDark, 0, 0.27, 0, pg, false);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const frond = addBox(0.09, 0.025, 0.34, mLeaf, Math.sin(ang) * 0.11, 0.42 + (i % 2) * 0.06, Math.cos(ang) * 0.11, pg, false);
      frond.rotation.y = ang;
      frond.rotation.x = -0.58 - (i % 2) * 0.16;
    }
    parent.add(pg);
  };

  const addDownpipe = (x, z, bottomY, topY, parent = root) => {
    const h = topY - bottomY;
    addCyl(0.045, 0.045, h, 8, mWeathered, x, bottomY + h / 2, z, parent);
    for (let y = bottomY + 0.6; y < topY - 0.3; y += 1.55) {
      addBox(0.12, 0.045, 0.11, mGateDark, x, y, z - 0.015, parent, false);
    }
    const shoe = addCyl(0.045, 0.045, 0.18, 8, mWeathered, x, bottomY + 0.07, z + 0.06, parent, false);
    shoe.rotation.x = 0.65;
  };

  const addWindow = (w, h, x, y, z, panes = 2, parent = root, rotY = 0, shutters = false) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;
    const fT = 0.075;
    addBox(w, fT, 0.12, mTeak, 0, h / 2 - fT / 2, 0.02, wg);
    addBox(w, fT, 0.12, mTeak, 0, -h / 2 + fT / 2, 0.02, wg);
    addBox(fT, h, 0.12, mTeak, -w / 2 + fT / 2, 0, 0.02, wg);
    addBox(fT, h, 0.12, mTeak, w / 2 - fT / 2, 0, 0.02, wg);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w - fT * 1.4, h - fT * 1.4, 0.03), mGlass);
    glass.position.z = 0.01;
    wg.add(glass);
    const innerW = w - fT * 2;
    for (let p = 1; p < panes; p++) {
      addBox(0.055, h - fT, 0.11, mTeak, -innerW / 2 + (p / panes) * innerW, 0, 0.025, wg);
    }
    // Horizontal mid-rail sash
    addBox(innerW, 0.042, 0.09, mTeak, 0, 0.12, 0.025, wg, false);
    for (let b = 1; b <= 3; b++) {
      addBox(innerW, 0.018, 0.018, mGateLight, 0, -h / 2 + (b / 4) * h, 0.055, wg, false);
    }
    // Concrete sill with drip projection
    addBox(w + 0.18, 0.07, 0.22, mWhiteBand, 0, -h / 2 - 0.035, 0.09, wg);
    // Cantilevered Kerala chajja (sunshade) with drip edge and side cheeks
    addBox(w + 0.36, 0.075, 0.46, mWhiteBand, 0, h / 2 + 0.12, 0.21, wg);
    addBox(w + 0.38, 0.055, 0.045, mConcrete, 0, h / 2 + 0.075, 0.42, wg, false);
    [-1, 1].forEach((side) => {
      addBox(0.06, 0.24, 0.42, mWhiteBand, side * (w / 2 + 0.15), h / 2 - 0.01, 0.19, wg);
    });
    // Optional open hinged teak shutters with recessed panels
    if (shutters) {
      const sw = Math.min(0.42, w * 0.26);
      [-1, 1].forEach((side) => {
        const sx = side * (w / 2 + sw / 2 + 0.04);
        addBox(sw, h - 0.04, 0.045, mTeak, sx, 0, 0.05, wg);
        addBox(sw - 0.1, h * 0.36, 0.02, mTeakDark, sx, h * 0.2, 0.075, wg, false);
        addBox(sw - 0.1, h * 0.36, 0.02, mTeakDark, sx, -h * 0.2, 0.075, wg, false);
      });
    }
    parent.add(wg);
  };

  addBox(12.2, 0.06, 13.5, mDriveway, 0.4, 0.03, -0.4, root, false);
  for (let pz = -1.6; pz <= 5.2; pz += 0.65) {
    addBox(5.2, 0.065, 0.28, mDrivewayAlt, 2.25, 0.033, pz, root, false);
  }

  const shop = new THREE.Group();
  shop.position.set(-2.55, 0, 4.05);

  addBox(4.7, 3.05, 3.6, mCream, 0, 1.525, -0.55, shop);
  addBox(5.05, 0.18, 4.15, mConcrete, 0, 3.12, -0.42, shop);
  addBox(5.05, 0.24, 0.16, mWeathered, 0, 3.28, 1.56, shop);

  addBox(4.2, 0.18, 0.42, mConcrete, -0.1, 0.09, 1.85, shop);
  addBox(4.2, 0.36, 0.42, mConcrete, -0.1, 0.18, 1.48, shop);
  addBox(4.2, 0.54, 0.56, mShopPlinth, -0.1, 0.27, 1.06, shop);

  addBox(0.32, 2.55, 0.9, mWeathered, -2.25, 1.275, 0.98, shop);
  addBox(0.05, 1.65, 0.92, mWeathered, -2.42, 1.22, 0.95, shop, false);
  const rcmFront = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 1.65), mRcmMat);
  rcmFront.position.set(-2.42, 1.22, 1.415);
  shop.add(rcmFront);
  const rcmSide = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.65), mRcmMat);
  rcmSide.rotation.y = Math.PI / 2;
  rcmSide.position.set(-2.39, 1.22, 0.95);
  shop.add(rcmSide);

  addBox(0.32, 0.42, 0.12, mSteel, -1.78, 1.82, 1.22, shop);
  addBox(0.18, 0.14, 0.02, mShutterDark, -1.78, 1.88, 1.29, shop, false);

  const shW = 2.95;
  const shH = 2.08;
  const shZ = 1.26;
  addBox(shW, shH, 0.08, mShutterDark, -0.05, 0.54 + shH / 2, shZ - 0.03, shop);
  const slatCount = 16;
  for (let i = 0; i < slatCount; i++) {
    const sy = 0.61 + (i / slatCount) * (shH - 0.12);
    addBox(shW - 0.06, 0.085, 0.05, i % 2 === 0 ? mShutter : mShutterDark, -0.05, sy, shZ + 0.015, shop, false);
  }
  addBox(0.08, shH + 0.06, 0.12, mGateDark, -0.05 - shW / 2, 0.54 + shH / 2, shZ, shop);
  addBox(0.08, shH + 0.06, 0.12, mGateDark, -0.05 + shW / 2, 0.54 + shH / 2, shZ, shop);
  addBox(shW + 0.04, 0.09, 0.1, mGateDark, -0.05, 0.57, shZ + 0.02, shop);
  // Rolling shutter header box housing & center lock plate
  addBox(shW + 0.18, 0.24, 0.26, mShutterDark, -0.05, 0.54 + shH + 0.08, shZ + 0.08, shop);
  addBox(0.18, 0.12, 0.04, mSteel, -0.05, 0.69, shZ + 0.06, shop, false);
  addBox(0.45, 0.03, 0.06, mGateLight, -0.05, 0.59, shZ + 0.08, shop, false);

  // Electric conduit running up beside meter box
  addCyl(0.02, 0.02, 1.1, 6, mGateDark, -1.78, 2.55, 1.24, shop, false);
  // Subtle shopfront hardware prop: stacked plastic utility buckets on corner of plinth
  addCyl(0.15, 0.12, 0.28, 10, mSignBlueSide, 1.68, 0.68, 1.12, shop);
  addCyl(0.16, 0.15, 0.04, 10, mWhiteBand, 1.68, 0.82, 1.12, shop, false);
  addCyl(0.13, 0.11, 0.24, 10, mTerracotta, 1.68, 0.94, 1.12, shop);

  // Shopfront drip flashing & under-fascia tube light (lit automatically at night/monsoon)
  addBox(4.92, 0.07, 0.52, mRoofSheet, 0.0, 2.08, 1.56, shop);
  addBox(1.25, 0.045, 0.06, mLamp, -0.05, 2.02, 1.55, shop, false);
  addDownpipe(2.26, 1.32, 0.06, 3.06, shop);

  addBox(4.86, 1.48, 0.16, mSignBlueSide, 0.0, 2.86, 1.76, shop);
  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(4.86, 1.48), mSignFront);
  signFace.position.set(0.0, 2.86, 1.845);
  shop.add(signFace);

  root.add(shop);

  addBox(0.24, 6.8, 0.24, mConcreteDark, -4.95, 3.4, 5.45);
  addBox(0.26, 1.8, 0.26, mWhiteBand, -4.95, 0.9, 5.45);
  addBox(0.27, 0.26, 0.27, new THREE.MeshStandardMaterial({ color: 0xea8c1e, roughness: 0.7 }), -4.95, 2.08, 5.45);

  const gz = 5.42;
  const addGatePillar = (px, h = 2.05) => {
    addBox(0.62, h, 0.62, mWeathered, px, h / 2, gz);
    addBox(0.64, 0.34, 0.64, mConcrete, px, 0.17, gz);
    addBox(0.74, 0.10, 0.74, mWhiteBand, px, h + 0.05, gz);
    addBox(0.66, 0.07, 0.66, mConcrete, px, h + 0.12, gz);
    // Frosted entrance pillar lantern
    addBox(0.24, 0.06, 0.24, mGateDark, px, h + 0.18, gz, root, false);
    addBox(0.18, 0.24, 0.18, mLamp, px, h + 0.33, gz, root, false);
    addBox(0.26, 0.05, 0.26, mGateDark, px, h + 0.47, gz, root, false);
  };
  addGatePillar(-0.18, 2.08);
  addGatePillar(5.05, 2.05);
  // Subtle brass house nameplate plaque on left gate pillar
  addBox(0.38, 0.16, 0.03, mBrass, -0.18, 1.45, gz + 0.32, root, false);
  addBox(0.34, 0.12, 0.015, mTeakDark, -0.18, 1.45, gz + 0.338, root, false);

  const buildGateLeaf = (centerX, leafW) => {
    const lg = new THREE.Group();
    lg.position.set(centerX, 0, gz);
    const gH = 1.56;
    const baseY = 0.16;

    addBox(leafW, 0.08, 0.07, mGateSilver, 0, baseY + gH, 0, lg);
    addBox(leafW, 0.08, 0.07, mGateSilver, 0, baseY, 0, lg);
    addBox(0.08, gH + 0.08, 0.07, mGateSilver, -leafW / 2 + 0.04, baseY + gH / 2, 0, lg);
    addBox(0.08, gH + 0.08, 0.07, mGateSilver, leafW / 2 - 0.04, baseY + gH / 2, 0, lg);

    const panelW = 0.72;
    addBox(0.06, gH, 0.065, mGateSilver, -panelW / 2, baseY + gH / 2, 0, lg);
    addBox(0.06, gH, 0.065, mGateSilver, panelW / 2, baseY + gH / 2, 0, lg);
    addBox(panelW - 0.06, gH - 0.08, 0.025, mGateDark, 0, baseY + gH / 2, -0.015, lg, false);
    const stem = addBox(0.032, gH - 0.24, 0.03, mGateLight, -0.02, baseY + gH / 2, 0.01, lg, false);
    stem.rotation.z = -0.14;
    for (let f = 0; f < 7; f++) {
      const fy = baseY + 0.26 + f * 0.18;
      const len = 0.26 - Math.abs(f - 3) * 0.03;
      const lFrond = addBox(len, 0.035, 0.028, mGateLight, -0.12, fy, 0.012, lg, false);
      lFrond.rotation.z = 0.52;
      const rFrond = addBox(len, 0.035, 0.028, mGateLight, 0.11, fy + 0.04, 0.012, lg, false);
      rFrond.rotation.z = -0.45;
    }

    const sideW = (leafW - panelW - 0.16) / 2;
    const leftCx = -panelW / 2 - sideW / 2 - 0.04;
    const rightCx = panelW / 2 + sideW / 2 + 0.04;
    const slats = 10;
    for (let s = 0; s < slats; s++) {
      const sy = baseY + 0.12 + (s / (slats - 1)) * (gH - 0.24);
      addBox(sideW, 0.065, 0.04, mGateLight, leftCx, sy, 0, lg, false);
      addBox(sideW, 0.065, 0.04, mGateLight, rightCx, sy, 0, lg, false);
    }

    root.add(lg);
  };

  buildGateLeaf(1.26, 2.28);
  buildGateLeaf(3.60, 2.28);
  // Gate center latch & drop-bolt bar
  addBox(0.18, 0.08, 0.09, mGateDark, 2.43, 0.94, gz + 0.03, root, false);
  addBox(0.03, 0.5, 0.03, mSteel, 2.38, 0.4, gz + 0.04, root, false);

  const parked = new THREE.Group();
  parked.position.set(1.25, 0, 3.35);
  addBox(1.42, 0.9, 2.35, new THREE.MeshStandardMaterial({ color: 0x161a18, roughness: 0.4 }), 0, 0.85, 0, parked);
  addBox(1.36, 0.62, 2.05, new THREE.MeshStandardMaterial({ color: 0x1d2621, roughness: 0.65 }), 0, 1.56, 0, parked);
  addBox(1.18, 0.42, 0.08, mGlass, 0, 1.46, 1.04, parked);
  root.add(parked);

  // Right compound wall with damp-course skirting, pilasters & coping
  addBox(0.28, 1.55, 8.8, mWeathered, 5.05, 0.775, 0.95);
  addBox(0.32, 0.26, 8.84, mConcreteDark, 5.05, 0.13, 0.95);
  addBox(0.36, 0.09, 8.88, mWhiteBand, 5.05, 1.58, 0.95);
  [-2.6, 1.1, 3.8].forEach((bz) => {
    addBox(0.36, 1.58, 0.32, mWhiteBand, 5.05, 0.79, bz);
    addBox(0.42, 0.07, 0.38, mConcrete, 5.05, 1.62, bz);
  });

  // Terracotta potted plants flanking gate pillar and driveway corner
  addPotPlant(4.55, 0.06, 4.9, 1.0);
  addPotPlant(4.55, 0.06, -0.2, 0.9);

  const house = new THREE.Group();
  house.position.set(0.75, 0, -3.1);

  // Plinth with dark damp-course base, crisp trim lip & two entry steps
  addBox(8.6, 0.42, 6.8, mConcreteDark, 0, 0.21, 0, house);
  addBox(8.66, 0.07, 6.86, mWhiteBand, 0, 0.43, 0, house);
  addBox(1.9, 0.22, 0.46, mConcrete, -2.15, 0.22, 3.55, house);
  addBox(2.0, 0.14, 0.42, mConcreteDark, -2.15, 0.07, 3.92, house);
  // Potted plants flanking sit-out steps & rubber doormat
  addPotPlant(-3.45, 0.06, 3.65, 1.15, house);
  addPotPlant(-0.85, 0.06, 3.65, 1.05, house);
  addBox(0.86, 0.025, 0.48, mConcreteDark, -2.15, 0.44, 3.36, house, false);

  addBox(8.2, 3.1, 6.4, mCream, 0, 1.97, 0, house);
  // Front verandah columns with plinth bases & top capitals
  [-3.95, -0.35].forEach((cx) => {
    addBox(0.26, 3.1, 0.26, mWhiteBand, cx, 1.97, 3.15, house);
    addBox(0.38, 0.36, 0.38, mConcrete, cx, 0.62, 3.15, house);
    addBox(0.36, 0.14, 0.36, mWhiteBand, cx, 3.38, 3.15, house);
  });
  // Main teak entrance door with raised panels, brass handle & transom fanlight
  addBox(1.14, 2.28, 0.12, mTeakDark, -2.15, 1.56, 3.2, house);
  addBox(0.98, 2.16, 0.08, mTeak, -2.15, 1.56, 3.25, house);
  [-0.22, 0.22].forEach((sx) => {
    addBox(0.34, 0.78, 0.03, mTeakDark, -2.15 + sx, 1.98, 3.3, house, false);
    addBox(0.34, 0.78, 0.03, mTeakDark, -2.15 + sx, 0.98, 3.3, house, false);
  });
  addBox(0.03, 0.26, 0.04, mBrass, -2.02, 1.44, 3.31, house, false);
  addBox(1.04, 0.26, 0.08, mGlass, -2.15, 2.84, 3.22, house, false);
  addBox(1.12, 0.06, 0.12, mTeakDark, -2.15, 2.71, 3.24, house, false);
  addBox(0.04, 0.26, 0.1, mTeakDark, -2.15, 2.84, 3.24, house, false);
  // Porch ceiling lantern
  addBox(0.24, 0.06, 0.24, mGateDark, -2.15, 3.42, 3.35, house, false);
  addBox(0.18, 0.12, 0.18, mLamp, -2.15, 3.33, 3.35, house, false);

  addWindow(1.85, 1.48, 1.95, 2.12, 3.21, 2, house, 0, true);
  addBox(1.25, 3.1, 2.9, mCream, 4.45, 1.97, 0.65, house);
  addWindow(1.15, 1.35, 5.08, 2.08, 0.65, 2, house, Math.PI / 2, true);

  addBox(8.85, 0.16, 7.15, mSoffit, 0.1, 3.52, 0.12, house);
  addBox(8.98, 0.12, 7.26, mWhiteBand, 0.1, 3.66, 0.14, house);
  addBox(1.75, 0.18, 3.35, mWhiteBand, 4.55, 3.58, 0.68, house);

  addBox(8.0, 2.95, 6.1, mCream, 0.05, 5.18, -0.05, house);
  addBox(1.15, 2.95, 2.65, mCream, 4.45, 5.18, 0.6, house);

  // Upper balcony parapet, coping, balusters & steel rails
  addBox(3.85, 0.52, 0.16, mWhiteBand, -2.05, 3.98, 3.55, house);
  addBox(3.92, 0.07, 0.22, mConcrete, -2.05, 4.26, 3.55, house);
  for (let r = 0; r < 3; r++) {
    addBox(3.75, 0.035, 0.035, mSteel, -2.05, 4.4 + r * 0.16, 3.55, house, false);
  }
  for (let p = -5; p <= 5; p++) {
    addBox(0.032, 0.44, 0.032, mGateSilver, -2.05 + p * 0.34, 4.51, 3.55, house, false);
  }
  addBox(0.24, 2.95, 0.24, mWhiteBand, -3.9, 5.18, 3.52, house);
  addBox(0.24, 2.95, 0.24, mWhiteBand, -0.25, 5.18, 3.52, house);
  // Balcony sconce light
  addBox(0.14, 0.06, 0.16, mGateDark, -2.1, 6.26, 3.12, house, false);
  addBox(0.12, 0.14, 0.12, mLamp, -2.1, 6.17, 3.12, house, false);

  addBox(1.04, 2.15, 0.12, mTeakDark, -2.1, 4.82, 3.01, house);
  addBox(0.88, 2.04, 0.06, mTeak, -2.1, 4.82, 3.05, house);
  addBox(0.03, 0.22, 0.04, mBrass, -1.97, 4.74, 3.09, house, false);
  addWindow(1.55, 1.38, 1.85, 5.25, 3.01, 2, house, 0, true);
  addWindow(1.15, 1.3, 5.03, 5.22, 0.6, 2, house, Math.PI / 2, true);
  addWindow(1.45, 1.3, -4.06, 2.1, 0.1, 2, house, -Math.PI / 2);
  addWindow(1.45, 1.3, -3.96, 5.22, 0.1, 2, house, -Math.PI / 2);
  addWindow(1.6, 1.3, 0.2, 5.22, -3.11, 2, house, Math.PI);

  // Wall-mounted AC outdoor unit on right upper side wall with L-brackets
  addBox(0.32, 0.56, 0.78, mWhiteBand, 4.22, 5.45, -1.6, house);
  addBox(0.04, 0.42, 0.42, mGateDark, 4.39, 5.45, -1.66, house, false);
  [-0.26, 0.26].forEach((dz) => addBox(0.36, 0.04, 0.04, mGateDark, 4.2, 5.14, -1.6 + dz, house, false));

  // Rainwater downpipes on front corners
  addDownpipe(4.02, 3.24, 0.06, 6.72, house);
  addDownpipe(-3.92, 3.24, 0.06, 6.72, house);

  addBox(8.75, 0.18, 6.85, mWhiteBand, 0.12, 6.68, 0.18, house);
  addBox(8.98, 0.14, 7.12, mWhiteBand, 0.12, 6.84, 0.22, house);
  addBox(9.18, 0.12, 7.28, mCream, 0.12, 6.98, 0.24, house);
  addBox(8.2, 0.62, 6.2, mCream, 0.05, 7.36, -0.05, house);
  addBox(8.42, 0.10, 6.42, mWhiteBand, 0.05, 7.72, -0.05, house);
  // Corner parapet caps
  [-4.05, 4.15].forEach((px) => [-3.15, 3.05].forEach((pz) => {
    addBox(0.36, 0.18, 0.36, mWhiteBand, px, 7.78, pz, house);
  }));

  // Truss sheet roof with underside purlins & front fascia
  const trussRoof = addBox(6.8, 0.14, 6.6, mRoofSheet, 1.9, 8.22, 0.25, house);
  trussRoof.rotation.z = -0.10;
  for (let p = -2; p <= 2; p++) {
    const purlin = addBox(0.08, 0.09, 6.5, mGateDark, 1.9 + p * 1.35, 8.11 + p * -0.135, 0.25, house, false);
    purlin.rotation.z = -0.10;
  }
  const fascia = addBox(0.08, 0.18, 6.66, mGateDark, 5.28, 7.86, 0.25, house, false);
  fascia.rotation.z = -0.10;
  [[-1.2, 3.1], [4.6, 3.1], [-1.2, -2.8], [4.6, -2.8]].forEach(([px, pz]) => {
    addBox(0.10, 0.9, 0.10, mGateDark, px, 7.85, pz, house);
  });

  // Rooftop Sintex overhead water tank on raised steel stand
  [-0.4, 0.4].forEach((lx) => [-0.4, 0.4].forEach((lz) => addBox(0.06, 0.86, 0.06, mGateDark, -2.75 + lx, 7.45, -1.6 + lz, house)));
  addBox(1.18, 0.06, 1.18, mGateDark, -2.75, 7.9, -1.6, house);
  addCyl(0.55, 0.55, 1.32, 12, mShutterDark, -2.75, 8.59, -1.6, house);
  addCyl(0.22, 0.22, 0.08, 8, mGateDark, -2.75, 9.28, -1.6, house, false);

  // Rooftop solar water heater (tilted collector + horizontal insulated drum)
  [-0.5, 0.5].forEach((lx) => {
    addBox(0.05, 0.72, 0.05, mGateDark, -2.65 + lx, 7.42, 0.75, house);
    addBox(0.05, 0.36, 0.05, mGateDark, -2.65 + lx, 7.24, 1.65, house);
  });
  const panelFrame = addBox(1.42, 0.06, 1.12, mSteel, -2.65, 7.56, 1.22, house);
  panelFrame.rotation.x = 0.42;
  const panelGlass = addBox(1.32, 0.04, 1.02, mSolar, -2.65, 7.59, 1.22, house, false);
  panelGlass.rotation.x = 0.42;
  const solarTank = addCyl(0.24, 0.24, 1.5, 10, mSteel, -2.65, 7.96, 0.68, house);
  solarTank.rotation.z = Math.PI / 2;

  // DTH satellite dish on parapet corner
  addCyl(0.025, 0.025, 0.62, 6, mGateDark, -3.9, 8.0, 2.85, house, false);
  const dish = addCyl(0.34, 0.34, 0.05, 12, mWhiteBand, -3.9, 8.34, 2.9, house, false);
  dish.rotation.x = 0.85;

  root.add(house);

  const frontage = new THREE.Group();
  frontage.name = 'hero-front-apron';

  const apron = addBox(5.25, 0.08, 1.12, mConcrete, 2.42, 0.068, 6.0, frontage, false);
  apron.rotation.x = 0.055;
  [0.85, 2.42, 3.98].forEach((jx) => {
    const groove = addBox(0.035, 0.086, 1.08, mConcreteDark, jx, 0.07, 6.0, frontage, false);
    groove.rotation.x = 0.055;
  });

  [-2.6, 6.85].forEach((cx) => {
    const span = cx < 0 ? 4.4 : 3.2;
    addBox(span, 0.10, 0.56, mConcreteDark, cx, 0.064, 5.96, frontage, false);
    const slabs = Math.max(3, Math.round(span / 0.85));
    for (let s = 0; s < slabs; s++) {
      const sx = cx - span / 2 + (s + 0.5) * (span / slabs);
      addBox(span / slabs - 0.06, 0.115, 0.50, mConcrete, sx, 0.068, 5.96, frontage, false);
      addBox(0.14, 0.12, 0.045, mShutterDark, sx, 0.07, 6.12, frontage, false);
    }
  });

  const manhole = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 16), mGateDark);
  manhole.position.set(-1.35, 0.088, 7.18);
  frontage.add(manhole);
  const manholeRim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.028, 6, 16), mConcreteDark);
  manholeRim.rotation.x = Math.PI / 2;
  manholeRim.position.set(-1.35, 0.089, 7.18);
  frontage.add(manholeRim);

  root.add(frontage);

  const flat = flatten(root);
  flat.name = 'hero-tee-kay-home';
  return flat;
}
