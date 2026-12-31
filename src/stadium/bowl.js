/**
 * Jawaharlal Nehru International Stadium, Kaloor, Kochi (JLN / Kaloor Stadium).
 * Home of Kerala Blasters FC ("Manjappada").
 *
 * Builds:
 * - 3-tier elliptical concrete seating bowl with vibrant Manjappada yellow &
 *   Kerala Blasters blue tiers, radial aisle stairs, vomitories & LED ribbon bands.
 * - Mid-tier 360° glass VIP hospitality skyboxes & West Press / Broadcast Box.
 * - Exterior concrete colonnade drum, 48 inclined radial buttress ribs & decks.
 * - Cantilevered translucent PTFE white tensile roof canopy with radial steel
 *   trusses and open sky oculus above the pitch.
 * - 2 giant glowing LED video scoreboards (north & south rims).
 * - 4 signature towering inclined cantilevered concrete floodlight pylons with
 *   angled lamp banks, service catwalks, pulsing red aviation obstruction beacons,
 *   and soft night volumetric-style light cones.
 * - 4 cardinal entrance porticos with glowing bilingual Malayalam+English signage
 *   (North Main VIP Gate 1 + drive-in tunnel left 100% clear for JLN Pitch!).
 */
import * as THREE from 'three';
import {
  BOWL,
  PITCH,
  STADIUM_ANGLE,
  toWorld as defaultToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 12, 10);

const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _d = new THREE.Vector3();

/** Push one triangle with automatic outward normal check against `outDir`. */
function pushTri(pos, uvs, a, b, c, ua, ub, uc, outDir) {
  _vA.set(a[0], a[1], a[2]);
  _vB.set(b[0], b[1], b[2]);
  _vC.set(c[0], c[1], c[2]);
  _e1.subVectors(_vB, _vA);
  _e2.subVectors(_vC, _vA);
  _n.crossVectors(_e1, _e2);
  if (outDir) {
    _d.set(outDir[0], outDir[1], outDir[2]);
    if (_n.dot(_d) < 0) {
      pos.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
      uvs.push(ua[0], ua[1], uc[0], uc[1], ub[0], ub[1]);
      return;
    }
  }
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
}

/** Instanced batch helper keeping draw calls lean. */
function createInstancer(geometry, material, { castShadow = false, receiveShadow = true } = {}) {
  const list = [];
  return {
    add(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
      list.push([x, y, z, sx, sy, sz, rx, ry, rz]);
    },
    addObject(obj) {
      obj.updateMatrix();
      list.push(obj.matrix.clone());
    },
    build(parent) {
      if (!list.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (entry.isMatrix4) {
          mesh.setMatrixAt(i, entry);
        } else {
          const [x, y, z, sx, sy, sz, rx, ry, rz] = entry;
          _dummy.position.set(x, y, z);
          _dummy.rotation.set(rx, ry, rz);
          _dummy.scale.set(sx, sy, sz);
          _dummy.updateMatrix();
          mesh.setMatrixAt(i, _dummy.matrix);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      parent.add(mesh);
      return mesh;
    },
  };
}

/**
 * Create a smooth elliptical frustum ribbon (seating tier, roof membrane, or facade wall)
 * with optional angular cutout function `skipSegment(midAngle)`.
 */
function createEllipseRibbon({
  rx0,
  rz0,
  y0,
  rx1,
  rz1,
  y1,
  segments = 72,
  uRepeat = 1,
  vRepeat = 1,
  outward = false,
  skipSegment = null,
}) {
  const pos = [];
  const uvs = [];
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const a0 = t0 * Math.PI * 2;
    const a1 = t1 * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    if (skipSegment && skipSegment(am)) continue;

    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);

    const p00 = [rx0 * c0, y0, rz0 * s0];
    const p10 = [rx0 * c1, y0, rz0 * s1];
    const p11 = [rx1 * c1, y1, rz1 * s1];
    const p01 = [rx1 * c0, y1, rz1 * s0];

    const dir = outward
      ? [Math.cos(am), 0.25, Math.sin(am)]
      : [-Math.cos(am), 0.6, -Math.sin(am)];

    const u0 = t0 * uRepeat;
    const u1 = t1 * uRepeat;
    pushTri(pos, uvs, p00, p10, p11, [u0, 0], [u1, 0], [u1, vRepeat], dir);
    pushTri(pos, uvs, p00, p11, p01, [u0, 0], [u1, vRepeat], [u0, vRepeat], dir);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Skip segments around the North drive-in tunnel (`angle ≈ -π/2` or `3π/2`). */
function isNorthTunnelAngle(angle, halfWidthMeters, refRx) {
  const x = Math.cos(angle) * refRx;
  const z = Math.sin(angle);
  return z < -0.5 && Math.abs(x) < halfWidthMeters;
}

/** Create emissive sign board with Malayalam + English bilingual text. */
function addSignBoard(parent, lights, {
  lines,
  bg = '#0b3c8a',
  fg = '#ffffff',
  accent = '#facc15',
  border = '#facc15',
  width = 20,
  height = 4,
  texW = 1280,
  texH = 256,
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  baseGlow = 1.4,
  lightGroup = 'scoreboard',
  frameMat = null,
}) {
  const tex = makeSignTexture({ lines, bg, fg, accent, border, width: texW, height: texH });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: baseGlow * 0.35,
    roughness: 0.32,
    metalness: 0.1,
  });
  if (lights) lights.add(mat, baseGlow, lightGroup);

  const grp = new THREE.Group();
  grp.position.set(x, y, z);
  grp.rotation.y = rotY;
  if (frameMat) {
    const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, height + 0.8, 0.7), frameMat);
    back.position.z = -0.38;
    grp.add(back);
  }
  grp.add(new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat));
  parent.add(grp);
  return { group: grp, material: mat };
}

/** Build the crisp 3-tier seating bowl, aisle stairs, vomitories, VIP skyboxes & LED ribbons. */
function buildSeatingBowl(parent, mats, lights, addWorldBox) {
  const bowlGrp = new THREE.Group();
  parent.add(bowlGrp);
  const segs = 72;

  const yellowRibbonMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xeab308,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const blueRibbonMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.5,
    roughness: 0.35,
  });
  const vomitoryMat = new THREE.MeshStandardMaterial({
    color: 0x12161c,
    roughness: 0.95,
  });
  const vipGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe2a8,
    emissive: 0xffc668,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });

  if (lights) {
    lights.add(yellowRibbonMat, 1.3, 'adboard');
    lights.add(blueRibbonMat, 1.25, 'adboard');
    lights.add(vipGlowMat, 1.15, 'default');
  }

  // 1. Pitch-level parapet wall separating runoff apron from Tier 1 (open at north tunnel!)
  const parapetGeo = createEllipseRibbon({
    rx0: BOWL.innerRx,
    rz0: BOWL.innerRz,
    y0: 0,
    rx1: BOWL.innerRx,
    rz1: BOWL.innerRz,
    y1: 1.45,
    segments: segs,
    outward: false,
    skipSegment: (a) => isNorthTunnelAngle(a, 6.2, BOWL.innerRx),
  });
  const parapet = new THREE.Mesh(parapetGeo, mats.blastersBlue);
  parapet.receiveShadow = true;
  bowlGrp.add(parapet);

  // 2. Three seating tiers (T1 Yellow, T2 Blue, T3 Yellow — Manjappada heartland!)
  const stairs = createInstancer(UNIT_BOX, mats.concrete);
  const vomitories = createInstancer(UNIT_BOX, vomitoryMat);

  for (const tier of BOWL.tiers) {
    const isT1 = tier.id === 1;
    const seatMat = tier.primary === 'yellow' ? mats.yellowSeats : mats.blueSeats;
    const seatGeo = createEllipseRibbon({
      rx0: tier.innerRx,
      rz0: tier.innerRz,
      y0: tier.y0,
      rx1: tier.outerRx,
      rz1: tier.outerRz,
      y1: tier.y1,
      segments: segs,
      uRepeat: 1,
      vRepeat: Math.max(1, tier.rows / 6),
      outward: false,
      skipSegment: isT1 ? (a) => isNorthTunnelAngle(a, 6.5, tier.innerRx) : null,
    });
    const mesh = new THREE.Mesh(seatGeo, seatMat);
    mesh.receiveShadow = true;
    bowlGrp.add(mesh);

    // Underside structural concrete shell beneath each upper tier
    const underGeo = createEllipseRibbon({
      rx0: tier.innerRx,
      rz0: tier.innerRz,
      y0: tier.y0 - 0.85,
      rx1: tier.outerRx,
      rz1: tier.outerRz,
      y1: tier.y1 - 0.85,
      segments: segs,
      outward: true,
      skipSegment: isT1 ? (a) => isNorthTunnelAngle(a, 6.5, tier.innerRx) : null,
    });
    bowlGrp.add(new THREE.Mesh(underGeo, mats.darkConcrete));

    // Glowing tier-front fascia LED ribbon band
    const ribbonGeo = createEllipseRibbon({
      rx0: tier.innerRx - 0.15,
      rz0: tier.innerRz - 0.15,
      y0: tier.y0 - 0.72,
      rx1: tier.innerRx - 0.15,
      rz1: tier.innerRz - 0.15,
      y1: tier.y0 + 0.1,
      segments: segs,
      outward: false,
      skipSegment: isT1 ? (a) => isNorthTunnelAngle(a, 6.5, tier.innerRx) : null,
    });
    bowlGrp.add(new THREE.Mesh(ribbonGeo, tier.primary === 'yellow' ? yellowRibbonMat : blueRibbonMat));

    // 24 radial concrete aisle stairs + mid-tier vomitory tunnel openings
    const aisleCount = 24;
    for (let i = 0; i < aisleCount; i++) {
      const a = (i / aisleCount) * Math.PI * 2;
      if (isT1 && isNorthTunnelAngle(a, 8.5, tier.innerRx)) continue;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const x0 = tier.innerRx * c;
      const z0 = tier.innerRz * s;
      const x1 = tier.outerRx * c;
      const z1 = tier.outerRz * s;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const my = (tier.y0 + tier.y1) * 0.5 + 0.12;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const dy = tier.y1 - tier.y0;
      const hLen = Math.hypot(dx, dz);
      const len = Math.hypot(hLen, dy);

      const stairObj = new THREE.Object3D();
      stairObj.position.set(mx, my, mz);
      stairObj.rotation.order = 'YXZ';
      stairObj.rotation.y = Math.atan2(dx, dz);
      stairObj.rotation.x = -Math.atan2(dy, hLen);
      stairObj.scale.set(1.3, 0.25, len);
      stairs.addObject(stairObj);

      // Vomitory tunnel cutout on alternating aisles
      if (i % 2 === 0) {
        const vt = 0.52;
        const vx = x0 + dx * vt;
        const vz = z0 + dz * vt;
        const vy = tier.y0 + dy * vt + 0.6;
        const vObj = new THREE.Object3D();
        vObj.position.set(vx, vy, vz);
        vObj.rotation.y = Math.atan2(dx, dz);
        vObj.scale.set(3.2, 2.3, 1.4);
        vomitories.addObject(vObj);
      }
    }
  }
  stairs.build(bowlGrp);
  vomitories.build(bowlGrp);

  // 3. 360° Mid-tier VIP Hospitality Skybox Ring + Warm Glowing Interiors
  const vip = BOWL.vipBand;
  const vipCoreGeo = createEllipseRibbon({
    rx0: vip.innerRx + 1.1,
    rz0: vip.innerRz + 1.1,
    y0: vip.y0,
    rx1: vip.innerRx + 1.1,
    rz1: vip.innerRz + 1.1,
    y1: vip.y1,
    segments: segs,
    outward: false,
  });
  bowlGrp.add(new THREE.Mesh(vipCoreGeo, vipGlowMat));

  const vipGlassGeo = createEllipseRibbon({
    rx0: vip.innerRx,
    rz0: vip.innerRz,
    y0: vip.y0,
    rx1: vip.innerRx,
    rz1: vip.innerRz,
    y1: vip.y1,
    segments: segs,
    outward: false,
  });
  const skyGlass = mats.skyboxGlass.clone();
  skyGlass.transparent = true;
  skyGlass.opacity = 0.72;
  skyGlass.side = THREE.DoubleSide;
  bowlGrp.add(new THREE.Mesh(vipGlassGeo, skyGlass));

  // Projecting West Press & Broadcast Box overlooking midfield!
  const pressBox = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
  pressBox.scale.set(5.2, 4.4, 34);
  pressBox.position.set(-vip.innerRx + 1.0, vip.y0 + 2.2, 0);
  bowlGrp.add(pressBox);

  const pressWin = new THREE.Mesh(UNIT_BOX, vipGlowMat);
  pressWin.scale.set(5.45, 2.6, 32);
  pressWin.position.set(-vip.innerRx + 1.0, vip.y0 + 2.3, 0);
  bowlGrp.add(pressWin);

  // 4. Drive-in North Players / Pitch Tunnel side walls (x: -5.5..+5.5 completely clear!)
  const tun = PITCH.tunnel;
  const tunLen = tun.z1 - tun.z0;
  const tunCz = (tun.z0 + tun.z1) / 2;
  for (const side of [-1, 1]) {
    const wx = side * (Math.abs(tun.x0) + 0.9);
    const wall = new THREE.Mesh(UNIT_BOX, mats.concrete);
    wall.scale.set(1.6, tun.clearanceHeight + 1.2, tunLen);
    wall.position.set(wx, (tun.clearanceHeight + 1.2) / 2, tunCz);
    wall.receiveShadow = true;
    bowlGrp.add(wall);

    // Racing stripe inside tunnel
    const stripe = new THREE.Mesh(UNIT_BOX, mats.blastersYellow);
    stripe.scale.set(1.72, 0.7, tunLen);
    stripe.position.set(wx, 1.4, tunCz);
    bowlGrp.add(stripe);

    addWorldBox({ x0: wx - 0.85, x1: wx + 0.85, z0: tun.z0, z1: tun.z1 });
  }
  const tunRoof = new THREE.Mesh(UNIT_BOX, mats.darkConcrete);
  tunRoof.scale.set(tun.x1 - tun.x0 + 3.4, 0.9, tunLen);
  tunRoof.position.set(0, tun.clearanceHeight + 0.45, tunCz);
  bowlGrp.add(tunRoof);
}

/**
 * Exterior 360° concrete drum, 48 inclined radial structural buttress ribs,
 * external concourse slabs, and chord colliders (leaving GATE-1 open!).
 */
function buildExteriorColonnade(parent, mats, addWorldBox) {
  const grp = new THREE.Group();
  parent.add(grp);

  const rx = BOWL.outerRx;
  const rz = BOWL.outerRz;
  const h = BOWL.facadeHeight;

  // Solid architectural concrete lower wall & upper ring bands (open at GATE-1 north!)
  const skipGate1 = (a) => isNorthTunnelAngle(a, 8.2, rx);
  const lowerDrum = new THREE.Mesh(
    createEllipseRibbon({
      rx0: rx - 1.5, rz0: rz - 1.5, y0: 0,
      rx1: rx - 1.5, rz1: rz - 1.5, y1: 11.2,
      segments: 72, outward: true, skipSegment: skipGate1,
    }),
    mats.concrete,
  );
  lowerDrum.castShadow = true;
  lowerDrum.receiveShadow = true;
  grp.add(lowerDrum);

  const upperDrum = new THREE.Mesh(
    createEllipseRibbon({
      rx0: rx - 1.0, rz0: rz - 1.0, y0: 11.2,
      rx1: rx + 1.5, rz1: rz + 1.5, y1: h,
      segments: 72, outward: true,
    }),
    mats.concrete,
  );
  upperDrum.castShadow = true;
  upperDrum.receiveShadow = true;
  grp.add(upperDrum);

  // Horizontal Manjappada yellow & Kerala Blasters blue exterior branding stripes
  for (const [sy, sh, mat] of [[11.0, 1.4, mats.blastersBlue], [22.1, 1.25, mats.blastersYellow], [32.7, 1.5, mats.blastersBlue]]) {
    const band = new THREE.Mesh(
      createEllipseRibbon({
        rx0: rx + 1.55, rz0: rz + 1.55, y0: sy,
        rx1: rx + 1.65, rz1: rz + 1.65, y1: sy + sh,
        segments: 72, outward: true,
      }),
      mat,
    );
    grp.add(band);
  }

  // 48 sweeping inclined concrete buttress ribs (iconic Kaloor Stadium rhythm!)
  const ribCount = BOWL.roof.ribCount;
  const ribs = createInstancer(UNIT_BOX, mats.concrete, { castShadow: true });
  const cols = createInstancer(UNIT_CYL, mats.darkConcrete, { castShadow: false });
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2;
    if (isNorthTunnelAngle(a, 8.8, rx)) continue;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Outward-leaning cantilevered rib rising from concourse to roof compression ring
    const bx = (rx + 1.2) * c;
    const bz = (rz + 1.2) * s;
    const tx = (rx + 4.8) * c;
    const tz = (rz + 4.8) * s;
    const dx = tx - bx;
    const dz = tz - bz;
    const dy = h + 1.5;
    const hLen = Math.hypot(dx, dz);
    const rLen = Math.hypot(hLen, dy);

    const obj = new THREE.Object3D();
    obj.position.set((bx + tx) * 0.5, dy * 0.5, (bz + tz) * 0.5);
    obj.rotation.order = 'YXZ';
    obj.rotation.y = Math.atan2(dx, dz);
    obj.rotation.x = Math.atan2(hLen, dy);
    obj.scale.set(1.35, rLen, 2.8);
    ribs.addObject(obj);

    // Outer colonnade concrete column
    cols.add((rx + 3.2) * c, 5.6, (rz + 3.2) * s, 1.4, 11.2, 1.4);
  }
  ribs.build(grp);
  cols.build(grp);

  // Tangent chord colliders around exterior ellipse (leaving GATE-1 North x:-8.5..8.5 completely OPEN!)
  const colSegs = 32;
  for (let i = 0; i < colSegs; i++) {
    const a0 = (i / colSegs) * Math.PI * 2;
    const a1 = ((i + 1) / colSegs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const x0 = rx * Math.cos(a0), z0 = rz * Math.sin(a0);
    const x1 = rx * Math.cos(a1), z1 = rz * Math.sin(a1);
    // Skip any chord whose endpoints cross near the wide North Gate-1 drive-in portal
    if (Math.sin(am) < -0.5 && (Math.abs(x0) < 11 || Math.abs(x1) < 11 || Math.abs((x0 + x1) * 0.5) < 18)) continue;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const chord = Math.hypot(x1 - x0, z1 - z0);
    const rot = -Math.atan2(z1 - z0, x1 - x0);
    addWorldBox({ x0: cx - chord * 0.51, x1: cx + chord * 0.51, z0: cz - 2.2, z1: cz + 2.2 }, rot);
  }
}

/**
 * Cantilevered white PTFE tensile roof canopy hovering over all 3 seating tiers
 * with 48 radial steel trusses and wide open sky oculus above the pitch!
 */
function buildRoofCanopy(parent, mats, lights) {
  const { innerRx, innerRz, outerRx, outerRz, minY, maxY, ribCount } = BOWL.roof;
  const grp = new THREE.Group();
  parent.add(grp);

  // Gently upward-curved translucent white tensile membrane canopy
  const canopyGeo = createEllipseRibbon({
    rx0: innerRx, rz0: innerRz, y0: maxY,
    rx1: outerRx, rz1: outerRz, y1: minY,
    segments: 72, uRepeat: 12, vRepeat: 1, outward: true,
  });
  const canopy = new THREE.Mesh(canopyGeo, mats.roofMembrane);
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  grp.add(canopy);

  // Inner tension ring cable truss overlooking the open pitch oculus
  const innerRim = new THREE.Mesh(
    createEllipseRibbon({
      rx0: innerRx, rz0: innerRz, y0: maxY - 0.85,
      rx1: innerRx + 0.6, rz1: innerRz + 0.6, y1: maxY + 0.55,
      segments: 72, outward: false,
    }),
    mats.steel,
  );
  grp.add(innerRim);

  // Subtle glowing white under-canopy halo strip ringing the oculus
  const oculusGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 0.7,
    roughness: 0.25,
    side: THREE.DoubleSide,
  });
  if (lights) lights.add(oculusGlowMat, 1.5, 'floodlight');
  const oculusGlow = new THREE.Mesh(
    createEllipseRibbon({
      rx0: innerRx + 0.5, rz0: innerRz + 0.5, y0: maxY - 0.6,
      rx1: innerRx + 1.8, rz1: innerRz + 1.8, y1: maxY - 0.55,
      segments: 72, outward: false,
    }),
    oculusGlowMat,
  );
  grp.add(oculusGlow);

  // 48 cantilevered radial steel roof trusses
  const trusses = createInstancer(UNIT_BOX, mats.steel);
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x0 = innerRx * c, z0 = innerRz * s;
    const x1 = outerRx * c, z1 = outerRz * s;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dy = minY - maxY;
    const hLen = Math.hypot(dx, dz);
    const tLen = Math.hypot(hLen, dy);

    const obj = new THREE.Object3D();
    obj.position.set((x0 + x1) * 0.5, (maxY + minY) * 0.5 - 0.6, (z0 + z1) * 0.5);
    obj.rotation.order = 'YXZ';
    obj.rotation.y = Math.atan2(dx, dz);
    obj.rotation.x = -Math.atan2(dy, hLen);
    obj.scale.set(0.65, 1.1, tLen);
    trusses.addObject(obj);
  }
  trusses.build(grp);
}

/**
 * 2 giant glowing LED video scoreboards perched at North & South upper rims.
 */
function buildScoreboards(parent, mats, lights) {
  for (const sb of BOWL.scoreboards) {
    const holder = new THREE.Group();
    holder.position.set(sb.lx, sb.y, sb.lz);
    holder.rotation.y = sb.yaw;
    parent.add(holder);

    // Steel structural gantry frame rising from upper bowl rim
    for (const sx of [-sb.width * 0.36, sb.width * 0.36]) {
      const leg = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
      leg.scale.set(1.1, 10, 1.1);
      leg.position.set(sx, -sb.height * 0.5 - 1.5, -0.8);
      holder.add(leg);
    }

    addSignBoard(holder, lights, {
      lines: [
        { text: 'KBFC  2  —  1  AWAY', size: 112, weight: '800', color: '#facc15' },
        { text: "JLN STADIUM KOCHI · 78' LIVE", size: 64, color: '#ffffff' },
        { text: 'മഞ്ഞപ്പട · MANJAPPADA', size: 60, color: '#93c5fd' },
      ],
      bg: '#061936',
      fg: '#ffffff',
      accent: '#facc15',
      border: '#3b82f6',
      width: sb.width,
      height: sb.height,
      texW: 1024,
      texH: 512,
      baseGlow: 1.75,
      lightGroup: 'scoreboard',
      frameMat: mats.darkSteel,
    });
  }
}

/**
 * Signature 4 towering inclined cantilevered concrete floodlight pylons (JLN Kaloor icon!)
 * with angled lamp banks, service catwalks, pulsing red beacons, and soft night light cones.
 */
function buildFloodlightTowers(parent, mats, lights, addWorldBox) {
  const towers = [];
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf4f8ff,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xeef6ff,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2a1f,
    emissive: 0xff1e10,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  if (lights) {
    lights.add(lampGlowMat, 3.2, 'floodlight');
    lights.add(coneMat, 0.11, 'floodlight');
    lights.add(beaconMat, 2.6, 'beacon');
  }

  for (const fl of BOWL.floodlights) {
    const tGrp = new THREE.Group();
    tGrp.position.set(fl.lx, 0, fl.lz);
    parent.add(tGrp);

    // Direction horizontally pointing straight inward toward pitch center (0, 0)
    const dirX = -fl.lx;
    const dirZ = -fl.lz;
    const yawToCenter = Math.atan2(dirX, dirZ);

    const rig = new THREE.Group();
    rig.rotation.y = yawToCenter;
    tGrp.add(rig);

    // Heavy concrete plinth anchor pad
    const plinth = new THREE.Mesh(UNIT_CYL, mats.darkConcrete);
    plinth.scale.set(fl.baseRadius * 2.0, 3.6, fl.baseRadius * 2.0);
    plinth.position.y = 1.8;
    plinth.receiveShadow = true;
    rig.add(plinth);

    // Lower leaning reinforced concrete blade mast (rising 0 -> 46m, leaning 10m inward!)
    const lowerH = fl.height * 0.72;
    const lowerLen = Math.hypot(lowerH, 9.5);
    const lowerTilt = Math.atan2(9.5, lowerH);
    const lowerMast = new THREE.Mesh(UNIT_BOX, mats.concrete);
    lowerMast.scale.set(4.6, lowerLen, 3.1);
    lowerMast.position.set(0, lowerH * 0.5, 4.75);
    lowerMast.rotation.x = lowerTilt;
    lowerMast.castShadow = true;
    rig.add(lowerMast);

    // Upper steeply cantilevered concrete arm (46m -> 64m, leaning dramatically over the rim!)
    const upperH = fl.height - lowerH;
    const upperLean = 10.5;
    const upperLen = Math.hypot(upperH, upperLean);
    const upperTilt = Math.atan2(upperLean, upperH);
    const upperArm = new THREE.Mesh(UNIT_BOX, mats.concrete);
    upperArm.scale.set(4.0, upperLen, 2.5);
    upperArm.position.set(0, lowerH + upperH * 0.5, 9.5 + upperLean * 0.5);
    upperArm.rotation.x = upperTilt;
    upperArm.castShadow = true;
    rig.add(upperArm);

    // Blue & yellow Kerala Blasters tower accent stripes
    const stripe = new THREE.Mesh(UNIT_BOX, mats.blastersYellow);
    stripe.scale.set(4.8, 2.2, 3.3);
    stripe.position.set(0, lowerH * 0.45, 4.2);
    stripe.rotation.x = lowerTilt;
    rig.add(stripe);

    // Massive angled floodlight bank frame & maintenance catwalk at crown
    const headZ = 9.5 + upperLean + 1.2;
    const headY = fl.height;
    const bankFrame = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
    bankFrame.scale.set(fl.bankWidth, fl.bankHeight, 1.8);
    bankFrame.position.set(0, headY, headZ);
    bankFrame.rotation.x = 0.42; // tilted sharply down toward pitch!
    bankFrame.castShadow = true;
    rig.add(bankFrame);

    // Service catwalk bar behind bank
    const catwalk = new THREE.Mesh(UNIT_BOX, mats.steel);
    catwalk.scale.set(fl.bankWidth + 1.8, 0.45, 2.6);
    catwalk.position.set(0, headY - fl.bankHeight * 0.55, headZ - 1.4);
    rig.add(catwalk);

    // Glowing array of individual LED floodlight modules on front face
    const cols = 6;
    const rows = 3;
    const lamps = createInstancer(UNIT_BOX, lampGlowMat, { receiveShadow: false });
    const cw = (fl.bankWidth - 2.2) / cols;
    const rh = (fl.bankHeight - 1.8) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lx = (c - (cols - 1) * 0.5) * cw;
        const ly = (r - (rows - 1) * 0.5) * rh;
        const obj = new THREE.Object3D();
        obj.position.set(lx, ly, 0.96);
        obj.scale.set(cw * 0.78, rh * 0.72, 0.25);
        lamps.addObject(obj);
      }
    }
    const bankLocal = new THREE.Group();
    bankLocal.position.set(0, headY, headZ);
    bankLocal.rotation.x = 0.42;
    lamps.build(bankLocal);
    rig.add(bankLocal);

    // Soft volumetric-style additive night light cone aimed straight at pitch center
    const coneLen = 148;
    const coneGeo = new THREE.ConeGeometry(44, coneLen, 18, 1, true);
    coneGeo.translate(0, -coneLen * 0.5, 0);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, headY, headZ + 1.2);
    // Point cone downward toward pitch center (dist ≈ 140m, drop ≈ 64m)
    const pitchDist = Math.hypot(fl.lx, fl.lz) - 20;
    cone.rotation.x = -Math.atan2(pitchDist, headY);
    rig.add(cone);

    // Single gentle warm-white stadium pool light per pylon
    const pLight = new THREE.PointLight(0xf6f9ff, 180, 220, 1.4);
    pLight.position.set(0, headY - 4, headZ + 14);
    rig.add(pLight);
    if (lights) lights.add(pLight, 260, 'floodlight');

    // Pulsing red aviation obstruction beacon at top of pylon
    const beacon = new THREE.Mesh(UNIT_SPHERE, beaconMat);
    beacon.scale.setScalar(1.3);
    beacon.position.set(0, headY + fl.bankHeight * 0.62 + 1.4, headZ - 0.6);
    rig.add(beacon);

    // Inscribed octagon base collider (max reach <= 0.99 * baseRadius — ring road stays clear!)
    const h = fl.baseRadius * 0.7;
    const box = { x0: fl.lx - h, x1: fl.lx + h, z0: fl.lz - h, z1: fl.lz + h };
    addWorldBox(box, 0);
    addWorldBox(box, Math.PI / 4);

    towers.push({ beacon, pLight });
  }
  return { beaconMat, coneMat, towers };
}

/**
 * 4 cardinal entrance porticos with glowing bilingual Malayalam + English signage.
 * North Main VIP Gate 1 (`drivable: true`) leaves full clearance down into PITCH.tunnel!
 */
function buildGatePorticos(parent, mats, lights, addWorldBox) {
  for (const gate of BOWL.gates) {
    const grp = new THREE.Group();
    grp.position.set(gate.lx, 0, gate.lz);
    // Face outward along ellipse radial angle
    grp.rotation.y = Math.atan2(gate.lx, gate.lz);
    parent.add(grp);

    const w = gate.width;
    const h = gate.height;

    // Flanking monumental granite portal piers
    for (const side of [-1, 1]) {
      const px = side * (w * 0.5 + 1.9);
      const pier = new THREE.Mesh(UNIT_BOX, mats.granite);
      pier.scale.set(3.4, h + 3.2, 6.2);
      pier.position.set(px, (h + 3.2) * 0.5, 2.2);
      pier.castShadow = true;
      grp.add(pier);

      // Vertical yellow/blue Blasters accent strips
      const accent = new THREE.Mesh(UNIT_BOX, side < 0 ? mats.blastersYellow : mats.blastersBlue);
      accent.scale.set(0.65, h + 2.8, 6.5);
      accent.position.set(px - side * 1.4, (h + 2.8) * 0.5, 2.2);
      grp.add(accent);
    }

    // Overhead cantilevered portal canopy lintel
    const lintel = new THREE.Mesh(UNIT_BOX, mats.blastersBlue);
    lintel.scale.set(w + 8.6, 2.4, 7.6);
    lintel.position.set(0, h + 1.2, 2.2);
    lintel.castShadow = true;
    grp.add(lintel);

    const goldLip = new THREE.Mesh(UNIT_BOX, mats.blastersYellow);
    goldLip.scale.set(w + 9.0, 0.42, 7.9);
    goldLip.position.set(0, h + 0.05, 2.2);
    grp.add(goldLip);

    // Glowing bilingual signage fascia facing outward toward ring road & plaza
    const lines = gate.drivable
      ? [
          { text: 'JAWAHARLAL NEHRU INTERNATIONAL STADIUM', size: 54, weight: '800' },
          { text: 'ജവഹർലാൽ നെഹ്റു അന്താരാഷ്ട്ര സ്റ്റേഡിയം · KOCHI', size: 44, color: '#facc15' },
        ]
      : [
          { text: `${gate.id} · ${gate.name.toUpperCase()}`, size: 70, weight: '800' },
          { text: gate.ml, size: 52, color: '#facc15' },
        ];

    addSignBoard(grp, lights, {
      lines,
      bg: '#0b3c8a',
      fg: '#ffffff',
      accent: '#facc15',
      border: '#facc15',
      width: gate.drivable ? 24 : 15,
      height: gate.drivable ? 4.4 : 3.2,
      texW: gate.drivable ? 1536 : 1024,
      texH: 256,
      x: 0,
      y: h + 4.4,
      z: 6.2,
      rotY: 0,
      baseGlow: 1.55,
      lightGroup: 'default',
      frameMat: mats.darkSteel,
    });

    // Slim pier colliders only — Gate 1 roadway center stays 100% open!
    if (gate.drivable) {
      for (const side of [-1, 1]) {
        const px = gate.lx + side * (w * 0.5 + 1.9);
        addWorldBox({ x0: px - 1.7, x1: px + 1.7, z0: gate.lz - 5.2, z1: gate.lz + 1.2 });
      }
    }
  }
}

/**
 * Build the iconic Jawaharlal Nehru International Stadium bowl, roof canopy,
 * scoreboards, 4 leaning floodlight pylons, and 4 cardinal entrance porticos.
 */
export function buildBowl({
  group,
  addCollider = () => {},
  materials,
  lights,
  toWorld = defaultToWorld,
  localAngle = STADIUM_ANGLE,
}) {
  const root = new THREE.Group();
  root.name = 'stadium-bowl';
  group.add(root);

  // Collider rotation MUST be -localAngle + extraRot (matches grid.js overlapsBox & Three.js rotation.y)
  const addWorldBox = ({ x0, x1, z0, z1 }, extraRot = 0) => {
    const w = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    addCollider({
      x: w.x,
      z: w.z,
      hw: (x1 - x0) / 2,
      hd: (z1 - z0) / 2,
      r: -localAngle + extraRot,
    });
  };

  buildSeatingBowl(root, materials, lights, addWorldBox);
  buildExteriorColonnade(root, materials, addWorldBox);
  buildRoofCanopy(root, materials, lights);
  buildScoreboards(root, materials, lights);
  const flood = buildFloodlightTowers(root, materials, lights, addWorldBox);
  buildGatePorticos(root, materials, lights, addWorldBox);

  return {
    update(t = 0, _dt = 0, lightState = null) {
      const night = lightState?.night ?? 0.25;
      // Pulsing red aviation obstruction beacons atop all 4 64m floodlight pylons
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 1.6);
      const sharp = pulse * pulse * pulse;
      flood.beaconMat.emissiveIntensity = 0.65 + sharp * (2.6 + night * 1.4);
      // Soft atmospheric shimmer on floodlight cones at dusk/night
      const coneAlpha = Math.max(0.0, (night - 0.12) * 0.13);
      flood.coneMat.opacity = coneAlpha * (0.96 + 0.04 * Math.sin(t * 1.9));
    },
  };
}
