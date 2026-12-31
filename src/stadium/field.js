/**
 * Pitch, markings, goals, dugouts, animated LED perimeter boards, referee tunnel,
 * and athletics apron for Jawaharlal Nehru International Stadium, Kaloor, Kochi.
 */
import * as THREE from 'three';
import { PITCH, STADIUM_ANGLE, toWorld as layoutToWorld } from './layout.js';
import { makeSignTexture } from './materials.js';

function makeCanvasTexture(width, height, draw, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeGoalNetTexture() {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 3;
    const step = 16;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + h, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
    }
  }, { repeatX: 6, repeatY: 2 });
}

function makeLedBoardTexture() {
  return makeCanvasTexture(2048, 128, (ctx, w, h) => {
    // Bold Kerala Blasters yellow / blue scrolling matchday ribbon
    const segments = [
      { bg: '#0b3c8a', fg: '#facc15', text: 'KERALA BLASTERS FC  ·  മഞ്ഞപ്പട' },
      { bg: '#facc15', fg: '#0b3c8a', text: 'KOCHI  ·  JLN STADIUM KALOOR' },
      { bg: '#092d68', fg: '#ffffff', text: 'MANJAPPADA  ·  YELLOW ARMY  ★' },
      { bg: '#1d4ed8', fg: '#facc15', text: 'JAWAHARLAL NEHRU STADIUM' },
    ];
    const sw = w / segments.length;
    segments.forEach((seg, i) => {
      const x = i * sw;
      ctx.fillStyle = seg.bg;
      ctx.fillRect(x, 0, sw, h);
      // Thin bright top/bottom trim strips
      ctx.fillStyle = seg.fg;
      ctx.fillRect(x, 0, sw, 6);
      ctx.fillRect(x, h - 6, sw, 6);
      ctx.font = '800 44px "Inter", "Noto Sans Malayalam", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(seg.text, x + sw / 2, h / 2 + 2, sw - 28);
    });
  }, { repeatX: 1, repeatY: 1 });
}

function buildEllipseDiscGeo(rx, rz, segments = 64) {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
  const geo = new THREE.ShapeGeometry(shape, segments);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildEllipseWallGeo(rx, rz, thickness, height, { startAngle = 0, endAngle = Math.PI * 2, segments = 48 } = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const step = (endAngle - startAngle) / segments;
  for (let i = 0; i <= segments; i++) {
    const a = startAngle + i * step;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = i / segments;
    // Inner bottom, inner top, outer top, outer bottom
    const ix = (rx - thickness / 2) * c;
    const iz = (rz - thickness / 2) * s;
    const ox = (rx + thickness / 2) * c;
    const oz = (rz + thickness / 2) * s;
    positions.push(
      ix, 0, iz,
      ix, height, iz,
      ox, height, oz,
      ox, 0, oz,
    );
    uvs.push(u, 0, u, 1, u, 1, u, 0);
  }
  for (let i = 0; i < segments; i++) {
    const b = i * 4;
    const n = (i + 1) * 4;
    // Inner face
    indices.push(b, n, b + 1, b + 1, n, n + 1);
    // Top face
    indices.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
    // Outer face
    indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildField({ group, addCollider, materials, lights, toWorld = layoutToWorld, localAngle = STADIUM_ANGLE }) {
  const field = new THREE.Group();
  field.name = 'stadium_field';
  group.add(field);

  const registerBoxCollider = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld(cx, cz);
    addCollider({
      x: w.x,
      z: w.z,
      hw: Math.abs(x1 - x0) / 2,
      hd: Math.abs(z1 - z0) / 2,
      // Matches src/geometry/grid.js overlapsBox() & Three.js rotation.y convention
      r: -localAngle + extraRot,
    });
  };

  // =========================================================================
  // 1. PAVED PERIMETER APRON / TRACK, RUNOFF TURF & FIFA 105×68m PITCH
  // =========================================================================
  const apronMesh = new THREE.Mesh(
    buildEllipseDiscGeo(PITCH.apronRx, PITCH.apronRz, 64),
    materials.trackApron,
  );
  apronMesh.position.y = 0.04;
  apronMesh.receiveShadow = true;
  field.add(apronMesh);

  // Subtle white athletics lane ring stripes painted on apron
  const laneLineMat = new THREE.MeshBasicMaterial({
    color: 0xe6e4de,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -12,
  });
  for (const offset of [0.94, 0.9, 0.86]) {
    const ringGeo = new THREE.RingGeometry(0.996, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, laneLineMat);
    ring.scale.set(PITCH.apronRx * offset, 1, PITCH.apronRz * offset);
    ring.position.y = 0.048;
    field.add(ring);
  }

  // Green synthetic runoff turf pad (92×133m)
  const runoffW = PITCH.turfX1 - PITCH.turfX0;
  const runoffL = PITCH.turfZ1 - PITCH.turfZ0;
  const runoffGeo = new THREE.PlaneGeometry(runoffW, runoffL);
  runoffGeo.rotateX(-Math.PI / 2);
  const runoffMesh = new THREE.Mesh(runoffGeo, materials.runoffTurf);
  runoffMesh.position.y = 0.06;
  runoffMesh.receiveShadow = true;
  field.add(runoffMesh);

  // FIFA regulation 105×68m striped grass pitch (y = 0.08 matches vehicleGround!)
  const pitchGeo = new THREE.PlaneGeometry(PITCH.width, PITCH.length);
  pitchGeo.rotateX(-Math.PI / 2);
  const pitchMesh = new THREE.Mesh(pitchGeo, materials.pitchGrass);
  pitchMesh.position.y = 0.08;
  pitchMesh.receiveShadow = true;
  field.add(pitchMesh);

  // =========================================================================
  // 2. CRISP WHITE FIFA PITCH MARKINGS (instanced strips + exact arcs)
  // =========================================================================
  const lineW = 0.14;
  const lineY = 0.098;
  const lineMat = materials.markingWhite;
  const strips = [];
  const addLine = (ax, az, bx, bz, w = lineW) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    strips.push({
      x: (ax + bx) / 2,
      z: (az + bz) / 2,
      sx: w,
      sz: len + w * 0.5,
      rotY: Math.atan2(dx, dz),
    });
  };

  const hx = PITCH.width / 2;       // 34
  const hz = PITCH.length / 2;      // 52.5
  const px = PITCH.penaltyAreaWidth / 2; // 20.16
  const pd = PITCH.penaltyAreaDepth;     // 16.5
  const gx = PITCH.goalAreaWidth / 2;    // 9.16
  const gd = PITCH.goalAreaDepth;        // 5.5

  // Touchlines, goal lines & halfway line
  addLine(-hx, -hz, -hx, hz);
  addLine(hx, -hz, hx, hz);
  addLine(-hx, -hz, hx, -hz);
  addLine(-hx, hz, hx, hz);
  addLine(-hx, 0, hx, 0);

  // North & South penalty areas + 6-yard boxes + penalty spots
  for (const dir of [-1, 1]) {
    const gl = dir * hz;
    const pInner = gl - dir * pd;
    const gInner = gl - dir * gd;
    // Penalty box
    addLine(-px, gl, -px, pInner);
    addLine(px, gl, px, pInner);
    addLine(-px, pInner, px, pInner);
    // 6-yard box
    addLine(-gx, gl, -gx, gInner);
    addLine(gx, gl, gx, gInner);
    addLine(-gx, gInner, gx, gInner);

    // Penalty spot
    const spotZ = gl - dir * PITCH.penaltySpotDist;
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.24, 16), lineMat);
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(0, lineY, spotZ);
    field.add(spot);

    // Penalty arc (exact 9.15m radius outside penalty box)
    const halfArc = Math.acos((pd - PITCH.penaltySpotDist) / PITCH.centerCircleRadius);
    const arcGeo = new THREE.RingGeometry(
      PITCH.centerCircleRadius - lineW / 2,
      PITCH.centerCircleRadius + lineW / 2,
      32,
      1,
      dir === -1 ? Math.PI / 2 - halfArc : -Math.PI / 2 - halfArc,
      halfArc * 2,
    );
    arcGeo.rotateX(-Math.PI / 2);
    const arc = new THREE.Mesh(arcGeo, lineMat);
    arc.position.set(0, lineY, spotZ);
    field.add(arc);
  }

  // Center circle & center spot
  const ccGeo = new THREE.RingGeometry(
    PITCH.centerCircleRadius - lineW / 2,
    PITCH.centerCircleRadius + lineW / 2,
    64,
  );
  ccGeo.rotateX(-Math.PI / 2);
  const cc = new THREE.Mesh(ccGeo, lineMat);
  cc.position.y = lineY;
  field.add(cc);

  const centerSpot = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), lineMat);
  centerSpot.rotation.x = -Math.PI / 2;
  centerSpot.position.y = lineY;
  field.add(centerSpot);

  // 4 Corner arcs (r = 1.0 m)
  const corners = [
    [-hx, -hz, -Math.PI / 2],
    [hx, -hz, Math.PI],
    [hx, hz, Math.PI / 2],
    [-hx, hz, 0],
  ];
  for (const [cx, cz, thetaStart] of corners) {
    const cArc = new THREE.RingGeometry(1.0 - lineW / 2, 1.0 + lineW / 2, 16, 1, thetaStart, Math.PI / 2);
    cArc.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(cArc, lineMat);
    m.position.set(cx, lineY, cz);
    field.add(m);
  }

  // Technical area dashed white markings beside both dugouts
  for (const d of PITCH.dugouts) {
    const tx0 = -hx - 3.0;
    const tx1 = -hx - 0.8;
    const tz0 = d.lz - d.length / 2 - 1.0;
    const tz1 = d.lz + d.length / 2 + 1.0;
    addLine(tx0, tz0, tx1, tz0, 0.1);
    addLine(tx0, tz1, tx1, tz1, 0.1);
    for (let z = tz0; z < tz1 - 0.2; z += 1.4) {
      addLine(tx1, z, tx1, Math.min(tz1, z + 0.75), 0.1);
    }
  }

  // Flush all line strips in 1 InstancedMesh draw call
  const stripGeo = new THREE.PlaneGeometry(1, 1);
  stripGeo.rotateX(-Math.PI / 2);
  const stripInst = new THREE.InstancedMesh(stripGeo, lineMat, strips.length);
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const eul = new THREE.Euler();
  for (let i = 0; i < strips.length; i++) {
    const s = strips[i];
    pos.set(s.x, lineY, s.z);
    eul.set(0, s.rotY, 0);
    quat.setFromEuler(eul);
    scl.set(s.sx, 1, s.sz);
    mat4.compose(pos, quat, scl);
    stripInst.setMatrixAt(i, mat4);
  }
  stripInst.instanceMatrix.needsUpdate = true;
  field.add(stripInst);

  // =========================================================================
  // 3. REGULATION GOALS (posts, crossbar, stanchions & translucent mesh nets)
  // =========================================================================
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.35 });
  const netMat = new THREE.MeshBasicMaterial({
    map: makeGoalNetTexture(),
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const buildGoal = (dir) => {
    const g = new THREE.Group();
    const gw = PITCH.goalWidth;
    const gh = PITCH.goalHeight;
    const gd = PITCH.goalDepth;
    const gz = dir * hz;
    g.position.set(0, 0.08, gz);
    const out = dir; // +1 south, -1 north

    // Front upright posts
    const postGeo = new THREE.CylinderGeometry(0.065, 0.065, gh, 10);
    for (const sx of [-gw / 2, gw / 2]) {
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(sx, gh / 2, 0);
      p.castShadow = true;
      g.add(p);
    }
    // Crossbar
    const barGeo = new THREE.CylinderGeometry(0.065, 0.065, gw + 0.12, 10);
    barGeo.rotateZ(Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, postMat);
    bar.position.set(0, gh, 0);
    bar.castShadow = true;
    g.add(bar);

    // Rear angled support stanchions & bottom rear frame
    const strutLen = Math.hypot(gd, gh * 0.18);
    const rearBarGeo = new THREE.CylinderGeometry(0.045, 0.045, gw, 8);
    rearBarGeo.rotateZ(Math.PI / 2);
    const rearBot = new THREE.Mesh(rearBarGeo, postMat);
    rearBot.position.set(0, 0.05, out * gd);
    g.add(rearBot);

    const sideBotGeo = new THREE.CylinderGeometry(0.045, 0.045, gd, 8);
    sideBotGeo.rotateX(Math.PI / 2);
    const diagGeo = new THREE.CylinderGeometry(0.04, 0.04, Math.hypot(gd * 0.9, gh), 8);
    for (const sx of [-gw / 2, gw / 2]) {
      const sb = new THREE.Mesh(sideBotGeo, postMat);
      sb.position.set(sx, 0.05, out * gd / 2);
      g.add(sb);
      const topRear = new THREE.Mesh(sideBotGeo, postMat);
      topRear.position.set(sx, gh - 0.1, out * (gd * 0.25));
      topRear.scale.set(1, 0.52, 1);
      g.add(topRear);
      const diag = new THREE.Mesh(diagGeo, postMat);
      diag.position.set(sx, gh / 2, out * gd * 0.55);
      diag.rotation.x = out * Math.atan2(gd * 0.85, gh);
      g.add(diag);
    }

    // Netting panels (back, top, left, right)
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(gw, Math.hypot(gh, gd * 0.45)), netMat);
    backNet.position.set(0, gh / 2, out * gd * 0.78);
    backNet.rotation.x = -out * Math.atan2(gd * 0.42, gh);
    g.add(backNet);

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(gw, strutLen * 0.58), netMat);
    topNet.position.set(0, gh - 0.04, out * gd * 0.3);
    topNet.rotation.x = Math.PI / 2;
    g.add(topNet);

    const sideShape = new THREE.Shape();
    sideShape.moveTo(0, 0);
    sideShape.lineTo(gd, 0);
    sideShape.lineTo(gd * 0.58, gh);
    sideShape.lineTo(0, gh);
    sideShape.closePath();
    const sideNetGeo = new THREE.ShapeGeometry(sideShape);
    for (const sx of [-gw / 2, gw / 2]) {
      const sn = new THREE.Mesh(sideNetGeo, netMat);
      sn.position.set(sx, 0, 0);
      sn.rotation.y = out > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(sn);
    }
    field.add(g);
  };
  buildGoal(-1); // North goal
  buildGoal(1);  // South goal

  // =========================================================================
  // 4. ANIMATED CORNER FLAGS
  // =========================================================================
  const flagPivots = [];
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 });
  const flagClothMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0x3b2c00,
    emissiveIntensity: 0.12,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.03, 1.55, 6);
  const clothGeo = new THREE.PlaneGeometry(0.5, 0.32, 3, 1);
  clothGeo.translate(0.25, 0, 0);

  for (const [cx, cz] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]) {
    const pole = new THREE.Mesh(poleGeo, flagPoleMat);
    pole.position.set(cx, 0.85, cz);
    field.add(pole);
    const pivot = new THREE.Group();
    pivot.position.set(cx, 1.46, cz);
    const cloth = new THREE.Mesh(clothGeo, flagClothMat);
    pivot.add(cloth);
    field.add(pivot);
    flagPivots.push(pivot);
  }

  // =========================================================================
  // 5. GLASS-CANOPIED TEAM DUGOUTS, BENCHES & FOURTH OFFICIAL TABLE
  // =========================================================================
  const canopyGlassMat = new THREE.MeshStandardMaterial({
    color: 0xcbe8f6,
    roughness: 0.12,
    metalness: 0.25,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const awaySeatMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 });

  for (const d of PITCH.dugouts) {
    const isHome = d.id === 'home';
    const dg = new THREE.Group();
    dg.position.set(d.lx, 0.06, d.lz);

    // Low concrete pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(d.depth + 0.6, 0.14, d.length + 0.6), materials.darkConcrete);
    pad.position.y = 0.07;
    pad.receiveShadow = true;
    dg.add(pad);

    // Curved arch steel frame (3 arches along dugout length)
    for (const oz of [-d.length / 2, 0, d.length / 2]) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(d.depth * 0.65, 0.06, 6, 16, Math.PI * 0.58),
        materials.darkSteel,
      );
      arch.position.set(-0.25, 1.0, oz);
      arch.rotation.z = Math.PI * 0.46;
      dg.add(arch);
      // Rear vertical leg
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.9, 0.1), materials.darkSteel);
      leg.position.set(-d.depth / 2 + 0.1, 0.95, oz);
      dg.add(leg);
    }

    // Back & roof curved canopy glass
    const roof = new THREE.Mesh(new THREE.BoxGeometry(d.depth * 0.92, 0.06, d.length + 0.1), canopyGlassMat);
    roof.position.set(0.05, 2.22, 0);
    roof.rotation.z = -0.22;
    dg.add(roof);

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.9, d.length + 0.1), canopyGlassMat);
    back.position.set(-d.depth / 2 + 0.06, 1.08, 0);
    dg.add(back);

    // Two rows of contoured seats facing the pitch (+X)
    const seatMat = isHome ? materials.blastersYellow : awaySeatMat;
    const trimMat = isHome ? materials.blastersBlue : materials.darkSteel;
    for (let i = 0; i < 10; i++) {
      const sz = -d.length / 2 + 0.7 + (i / 9) * (d.length - 1.4);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.48), seatMat);
      seat.position.set(-0.45, 0.56, sz);
      dg.add(seat);
      const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 0.46), trimMat);
      backRest.position.set(-0.68, 0.88, sz);
      dg.add(backRest);
    }

    // Dugout header sign facing pitch (+X)
    const signTex = makeSignTexture({
      lines: [isHome ? 'KERALA BLASTERS FC · മഞ്ഞപ്പട' : 'VISITING TEAM BENCH'],
      bg: isHome ? '#0b3c8a' : '#1f2937',
      fg: isHome ? '#facc15' : '#f8fafc',
      accent: isHome ? '#facc15' : '#dc2626',
      width: 512,
      height: 64,
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    if (lights) lights.add(signMat, 1.1, 'adboard');
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, d.length), signMat);
    sign.position.set(d.depth * 0.42, 2.38, 0);
    dg.add(sign);

    field.add(dg);
    registerBoxCollider(d.lx - d.depth / 2 - 0.15, d.lx + d.depth / 2 + 0.15, d.lz - d.length / 2 - 0.15, d.lz + d.length / 2 + 0.15);
  }

  // Fourth official table at halfway touchline (-38.5, 0)
  const table = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.78, 2.2), materials.blastersBlue);
  table.position.set(-38.6, 0.45, 0);
  table.castShadow = true;
  field.add(table);
  registerBoxCollider(-39.2, -38.0, -1.2, 1.2);

  // =========================================================================
  // 6. ANIMATED LED PERIMETER AD BOARDS (split open at North drive-in tunnel!)
  // =========================================================================
  const ledTex = makeLedBoardTexture();
  const ledMat = new THREE.MeshBasicMaterial({
    map: ledTex,
    toneMapped: false,
  });
  if (lights) {
    lights.add((val, factor) => {
      const bright = 0.65 + factor * 0.65;
      ledMat.color.setScalar(bright);
    }, 1, 'adboard');
  }

  const addLedSegment = (ax, az, bx, bz, height = 1.05) => {
    const len = Math.hypot(bx - ax, bz - az);
    const angle = Math.atan2(bx - ax, bz - az);
    const g = new THREE.Group();
    g.position.set((ax + bx) / 2, height / 2 + 0.08, (az + bz) / 2);
    g.rotation.y = angle;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, height, len), materials.darkSteel);
    g.add(body);
    // Glowing LED face on both sides so readable from pitch and stands
    const faceGeo = new THREE.PlaneGeometry(len, height - 0.06);
    const uv = faceGeo.attributes.uv;
    const reps = Math.max(1, Math.round(len / 28));
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * reps);
    uv.needsUpdate = true;
    for (const sx of [-0.15, 0.15]) {
      const f = new THREE.Mesh(faceGeo, ledMat);
      f.position.x = sx;
      f.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(f);
    }
    field.add(g);
  };

  // East touchline (continuous)
  addLedSegment(38.5, -52, 38.5, 52);
  // West touchline (split around dugouts & 4th official table)
  addLedSegment(-38.5, -52, -38.5, -22);
  addLedSegment(-38.5, 22, -38.5, 52);
  // South end line (continuous behind goal)
  addLedSegment(-36, 57.5, 36, 57.5);
  // North end line (OPEN 13m center gap for Gate 1 -> Pitch drive-in tunnel!)
  addLedSegment(-36, -57.5, -6.5, -57.5);
  addLedSegment(6.5, -57.5, 36, -57.5);

  // =========================================================================
  // 7. NORTH DRIVE-IN PLAYERS / VEHICLE TUNNEL RAMP
  // =========================================================================
  const tun = PITCH.tunnel;
  const tunW = tun.x1 - tun.x0;
  const tunL = tun.z1 - tun.z0;
  const tunFloor = new THREE.Mesh(new THREE.PlaneGeometry(tunW, tunL + 8), materials.asphalt);
  tunFloor.rotation.x = -Math.PI / 2;
  tunFloor.position.set(0, 0.064, (tun.z0 + tun.z1) / 2 + 2);
  tunFloor.receiveShadow = true;
  field.add(tunFloor);

  // Blue & yellow Kerala Blasters edge stripes guiding into tunnel
  for (const sx of [-tunW / 2 + 0.35, tunW / 2 - 0.35]) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.32, tunL), materials.blastersYellow);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(sx, 0.072, (tun.z0 + tun.z1) / 2);
    field.add(stripe);
  }
  // Tunnel cheek walls (outside x=±5.6 so 11m bore stays wide open!)
  const tunStripMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d0,
    emissive: 0xffe6a0,
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });
  if (lights) lights.add(tunStripMat, 1.8, 'plaza');

  for (const side of [-1, 1]) {
    const wx = side * (tunW / 2 + 0.4);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 3.2, tunL - 10), materials.blastersBlue);
    wall.position.set(wx, 1.6, (tun.z0 + tun.z1) / 2);
    wall.receiveShadow = true;
    field.add(wall);
    // Illuminated warm guide strip along top of wall
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, tunL - 14), tunStripMat);
    strip.position.set(wx - side * 0.42, 2.85, (tun.z0 + tun.z1) / 2);
    field.add(strip);
    registerBoxCollider(wx - 0.4, wx + 0.4, tun.z0 + 5, tun.z1 - 5);
  }

  // Overhead tunnel portal header sign (sits at y = 6.3m, safely above clearanceHeight 6.0m!)
  const tunSignTex = makeSignTexture({
    lines: ['JLN STADIUM KOCHI  ·  PITCH TUNNEL', 'കളിക്കളം പ്രവേശനം'],
    bg: '#0b3c8a',
    fg: '#facc15',
    accent: '#facc15',
    width: 1024,
    height: 160,
  });
  const tunSignMat = new THREE.MeshStandardMaterial({
    map: tunSignTex,
    emissiveMap: tunSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
    roughness: 0.38,
  });
  if (lights) lights.add(tunSignMat, 1.4, 'plaza');
  const tunPortal = new THREE.Mesh(new THREE.BoxGeometry(tunW + 1.6, 1.4, 0.8), tunSignMat);
  tunPortal.position.set(0, tun.clearanceHeight + 0.85, tun.z1 - 1.5);
  field.add(tunPortal);

  // =========================================================================
  // 8. LOW CONCRETE APRON KERB WALL (open at North tunnel!)
  // =========================================================================
  // Angle -PI/2 is North (-Z); leave ±0.15 rad opening wide enough for 16m tunnel
  const wallGap = 0.15;
  const kerbGeo = buildEllipseWallGeo(
    PITCH.apronRx - 0.35,
    PITCH.apronRz - 0.35,
    0.55,
    1.15,
    { startAngle: -Math.PI / 2 + wallGap, endAngle: (3 * Math.PI) / 2 - wallGap, segments: 56 },
  );
  const kerbMesh = new THREE.Mesh(kerbGeo, materials.blastersBlue);
  kerbMesh.receiveShadow = true;
  field.add(kerbMesh);

  // Subtle yellow cap rail along apron wall
  const capGeo = buildEllipseWallGeo(
    PITCH.apronRx - 0.35,
    PITCH.apronRz - 0.35,
    0.65,
    0.16,
    { startAngle: -Math.PI / 2 + wallGap, endAngle: (3 * Math.PI) / 2 - wallGap, segments: 56 },
  );
  const capMesh = new THREE.Mesh(capGeo, materials.blastersYellow);
  capMesh.position.y = 1.15;
  field.add(capMesh);

  // Low ball-stop safety netting frame far behind south & north goal runoff areas (outside tunnel)
  const addBallStop = (x0, x1, z) => {
    const w = Math.abs(x1 - x0);
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.2), netMat);
    frame.position.set((x0 + x1) / 2, 1.7, z);
    field.add(frame);
    for (const px of [x0, (x0 + x1) / 2, x1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.3, 6), materials.darkSteel);
      post.position.set(px, 1.65, z);
      field.add(post);
    }
  };
  addBallStop(-24, 24, 64.5);
  addBallStop(-24, -7.5, -64.5);
  addBallStop(7.5, 24, -64.5);

  // =========================================================================
  // 9. ANIMATION UPDATE (zero per-frame allocations!)
  // =========================================================================
  function update(t = 0, _dt = 0, lightState = null) {
    // Scroll LED perimeter ad ribbon continuously
    if (ledTex && ledTex.offset) {
      ledTex.offset.x = (t * 0.04) % 1;
    }

    // Gentle breeze flutter on corner flags
    for (let i = 0; i < flagPivots.length; i++) {
      flagPivots[i].rotation.y = Math.sin(t * 2.4 + i * 1.1) * 0.25 + 0.35;
      flagPivots[i].rotation.z = Math.sin(t * 5.2 + i * 0.8) * 0.06;
    }

    // Subtle lift for dugout/tunnel signs under night/monsoon
    const night = typeof lightState === 'number' ? lightState : (lightState?.night ?? 0);
    flagClothMat.emissiveIntensity = 0.1 + night * 0.18;
  }

  return { update };
}
