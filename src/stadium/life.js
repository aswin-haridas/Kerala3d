/**
 * Electric matchday life & atmosphere for Jawaharlal Nehru International Stadium,
 * Kaloor, Kochi (JLN Stadium — home of Kerala Blasters FC / "Manjappada").
 *
 * Includes:
 * - ~4,400 instanced cheering fans across all 3 elliptical tiers with GPU Mexican wave
 * - 22 articulated animated footballers (Kerala Blasters vs Away) + referee + arcing ball
 * - Fluttering Manjappada supporter flags along tier rails
 * - Twinkling camera-flash sparkles across the stands (intensified at dusk/night)
 *
 * Zero per-frame allocations inside update(), zero colliders blocking the pitch.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOWL, PITCH } from './layout.js';

const PITCH_Y = 0.08;

// Deterministic PRNG (mulberry32)
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Shared GPU wave shader hook for InstancedMesh (zero CPU cost per frame!)
// ---------------------------------------------------------------------------
function attachWaveShader(material, timeUniform, kind = 'crowd') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    if (kind === 'crowd') {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 instPos = vec3(0.0);
           #ifdef USE_INSTANCING
             instPos = instanceMatrix[3].xyz;
           #endif
           float seatAng = atan(instPos.z, instPos.x);
           float wave = pow(max(0.0, sin(seatAng - uTime * 2.1)), 10.0);
           float cheer = abs(sin(uTime * 5.2 + seatAng * 17.0 + instPos.y * 2.7)) * 0.14;
           transformed.y += wave * 0.92 + cheer;`,
        );
    } else if (kind === 'flag') {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 fPos = vec3(0.0);
           #ifdef USE_INSTANCING
             fPos = instanceMatrix[3].xyz;
           #endif
           float phase = fPos.x * 0.17 + fPos.z * 0.13;
           float clothT = clamp(transformed.x / 2.8, 0.0, 1.0);
           transformed.z += sin(uTime * 6.5 - clothT * 5.0 + phase) * 0.28 * clothT;
           transformed.y += cos(uTime * 4.2 - clothT * 3.5 + phase) * 0.09 * clothT;`,
        );
    }
  };
  material.customProgramCacheKey = () => `jln-${kind}-wave`;
  return material;
}

// ---------------------------------------------------------------------------
// Match choreography: smooth passing & shooting sequence on the pitch
// ---------------------------------------------------------------------------
const MATCH_CYCLE = 36.0;
const PLAY_WAYPOINTS = [
  // [time, bx, bz, arcHeight]
  [0.0, 0.0, 0.0, 0.0],          // Kickoff center spot
  [2.5, -14.0, -8.0, 0.8],       // Blasters midfield build-up
  [5.2, -24.0, 12.0, 2.2],       // Diagonal switch to left wing
  [8.2, -21.0, 32.0, 0.9],       // Winger dribble toward south box
  [11.0, -4.0, 42.0, 5.2],       // High whipped cross into box!
  [12.8, 3.5, 51.0, 2.8],        // Header / shot toward south goal!
  [14.2, 8.0, 45.0, 1.6],        // Keeper parry deflection
  [17.0, 22.0, 28.0, 1.8],       // Away counter out right flank
  [20.2, 18.0, -4.0, 1.2],       // Through-ball past halfway
  [23.2, 20.0, -30.0, 1.0],      // Away attack north wing
  [26.0, 6.0, -40.0, 4.4],       // Lofted ball across north box
  [27.8, -2.5, -50.8, 2.1],      // Shot saved by Blasters keeper!
  [30.5, -14.0, -34.0, 3.0],     // Keeper distribution out left
  [33.4, -8.0, -10.0, 1.1],      // Recycle to midfield
  [36.0, 0.0, 0.0, 0.0],         // Seamless loop back to center
];

function sampleBall(t, out) {
  const u = ((t % MATCH_CYCLE) + MATCH_CYCLE) % MATCH_CYCLE;
  let i = 0;
  while (i < PLAY_WAYPOINTS.length - 2 && u > PLAY_WAYPOINTS[i + 1][0]) i++;
  const a = PLAY_WAYPOINTS[i];
  const b = PLAY_WAYPOINTS[i + 1];
  const k = Math.max(0, Math.min(1, (u - a[0]) / Math.max(0.001, b[0] - a[0])));
  const s = k * k * (3 - 2 * k);
  out.x = a[1] + (b[1] - a[1]) * s;
  out.z = a[2] + (b[2] - a[2]) * s;
  out.y = PITCH_Y + 0.16 + Math.sin(k * Math.PI) * b[3];
}

// ---------------------------------------------------------------------------
// Articulated low-poly footballer builder (grounded at y = 0)
// ---------------------------------------------------------------------------
function createPlayerRig(shirtColor, shortsColor, sockColor, skinColor, hairColor) {
  const rig = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.65 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: shortsColor, roughness: 0.7 });
  const sockMat = new THREE.MeshStandardMaterial({ color: sockColor, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.68 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.85 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.55 });

  // Torso (centered above hips)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), shirtMat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  rig.add(torso);

  // Pelvis / shorts waist
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.23), shortsMat);
  pelvis.position.y = 0.84;
  rig.add(pelvis);

  // Head + hair cap
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), skinMat);
  head.position.y = 1.62;
  rig.add(head);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  );
  hair.position.set(0, 1.64, -0.01);
  rig.add(hair);

  // Pivoted legs
  const makeLeg = (sx) => {
    const p = new THREE.Group();
    p.position.set(sx, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.34, 0.16), shortsMat);
    thigh.position.y = -0.17;
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, 0.13), sockMat);
    shin.position.y = -0.53;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.22), bootMat);
    boot.position.set(0, -0.77, 0.04);
    p.add(thigh, shin, boot);
    return p;
  };
  const legL = makeLeg(-0.11);
  const legR = makeLeg(0.11);
  rig.add(legL, legR);

  // Pivoted arms
  const makeArm = (sx) => {
    const p = new THREE.Group();
    p.position.set(sx, 1.41, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.13), shirtMat);
    sleeve.position.y = -0.11;
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.11), skinMat);
    fore.position.y = -0.37;
    p.add(sleeve, fore);
    return p;
  };
  const armL = makeArm(-0.27);
  const armR = makeArm(0.27);
  rig.add(armL, armR);

  return { group: rig, legL, legR, armL, armR };
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------
export function buildStadiumLife({ group, lights }) {
  const lifeGroup = new THREE.Group();
  lifeGroup.name = 'stadium-life';
  group.add(lifeGroup);

  const rand = makeRng(20260711);
  const uTime = { value: 0 };

  // -------------------------------------------------------------------------
  // 1. Instanced Cheering Crowd across all 3 elliptical tiers (GPU wave!)
  // -------------------------------------------------------------------------
  const fanTorsoParts = [
    normGeo(new THREE.CylinderGeometry(0.23, 0.27, 0.62, 6).translate(0, 0.31, 0)),
  ];
  const fanTorsoGeo = mergeGeometries(fanTorsoParts);
  const fanHeadGeo = new THREE.SphereGeometry(0.16, 6, 5);
  fanHeadGeo.translate(0, 0.78, 0);

  const seatMatrices = [];
  const torsoColors = [];
  const headColors = [];
  const colorTmp = new THREE.Color();

  const SKIN_TONES = [0x8d5524, 0xa86c3e, 0xc68642, 0x734222, 0xb87a4b, 0x995e36];
  const CROWD_YELLOW = [0xf5c400, 0xffd60a, 0xeab308, 0xfacc15];
  const CROWD_BLUE = [0x0c3b8a, 0x1d4ed8, 0x1e40af, 0x2563eb];
  const CROWD_AWAY = [0xdc2626, 0xb91c1c, 0xf8fafc];

  // Collect exact seat positions along BOWL.tiers ellipses
  for (const tier of BOWL.tiers) {
    const isLower = tier.id === 1;
    const isBlueTier = tier.primary === 'blue';
    const rowStep = isLower ? 2 : 2; // dense yet ultra-clean (~4,200 spectators)
    for (let r = 0; r < tier.rows; r += rowStep) {
      const f = (r + 0.5) / tier.rows;
      const rx = tier.innerRx + (tier.outerRx - tier.innerRx) * f;
      const rz = tier.innerRz + (tier.outerRz - tier.innerRz) * f;
      const y = tier.y0 + (tier.y1 - tier.y0) * f + 0.08;

      const circ = Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz)));
      const seatCount = Math.floor(circ / 2.25);

      for (let i = 0; i < seatCount; i++) {
        // Leave narrow radial vomitory aisles
        const ang = (i / seatCount) * Math.PI * 2 + (r % 2) * 0.008;
        const aisleMod = ((ang + Math.PI * 2) % (Math.PI / 8));
        if (aisleMod < 0.032) continue;

        const lx = rx * Math.cos(ang);
        const lz = rz * Math.sin(ang);

        // Skip North drive-in tunnel cutout on Tier 1
        if (isLower && lz < -55 && Math.abs(lx) < 9.5) continue;
        // Skip footprints directly behind giant North/South scoreboards on Tier 3
        if (tier.id === 3 && Math.abs(lx) < 13.5 && Math.abs(lz) > 111) continue;

        // Slight natural occupancy gap (~8%)
        if (rand() < 0.08) continue;

        // Build matrix facing inward toward pitch center
        const yaw = Math.atan2(-lx, -lz);
        const scale = 0.92 + rand() * 0.22;
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(lx, y, lz),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
          new THREE.Vector3(scale, scale, scale),
        );
        seatMatrices.push(m);

        // Vibrant Manjappada yellow / Blasters blue color-blocking (+ small away corner)
        const isAwayPocket = tier.id === 1 && ang > 0.25 && ang < 0.62;
        let cHex;
        if (isAwayPocket) {
          cHex = CROWD_AWAY[Math.floor(rand() * CROWD_AWAY.length)];
        } else if (isBlueTier) {
          cHex = rand() < 0.72
            ? CROWD_BLUE[Math.floor(rand() * CROWD_BLUE.length)]
            : rand() < 0.85
              ? CROWD_YELLOW[Math.floor(rand() * CROWD_YELLOW.length)]
              : 0xf8fafc;
        } else {
          cHex = rand() < 0.78
            ? CROWD_YELLOW[Math.floor(rand() * CROWD_YELLOW.length)]
            : rand() < 0.85
              ? CROWD_BLUE[Math.floor(rand() * CROWD_BLUE.length)]
              : 0xf8fafc;
        }
        colorTmp.setHex(cHex);
        torsoColors.push(colorTmp.r, colorTmp.g, colorTmp.b);

        colorTmp.setHex(SKIN_TONES[Math.floor(rand() * SKIN_TONES.length)]);
        headColors.push(colorTmp.r, colorTmp.g, colorTmp.b);
      }
    }
  }

  const fanCount = seatMatrices.length;
  const fanTorsoMat = attachWaveShader(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }),
    uTime,
    'crowd',
  );
  const fanHeadMat = attachWaveShader(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }),
    uTime,
    'crowd',
  );

  const fanTorsos = new THREE.InstancedMesh(fanTorsoGeo, fanTorsoMat, fanCount);
  const fanHeads = new THREE.InstancedMesh(fanHeadGeo, fanHeadMat, fanCount);
  for (let i = 0; i < fanCount; i++) {
    fanTorsos.setMatrixAt(i, seatMatrices[i]);
    fanHeads.setMatrixAt(i, seatMatrices[i]);
    colorTmp.setRGB(torsoColors[i * 3], torsoColors[i * 3 + 1], torsoColors[i * 3 + 2]);
    fanTorsos.setColorAt(i, colorTmp);
    colorTmp.setRGB(headColors[i * 3], headColors[i * 3 + 1], headColors[i * 3 + 2]);
    fanHeads.setColorAt(i, colorTmp);
  }
  fanTorsos.instanceMatrix.needsUpdate = true;
  fanHeads.instanceMatrix.needsUpdate = true;
  if (fanTorsos.instanceColor) fanTorsos.instanceColor.needsUpdate = true;
  if (fanHeads.instanceColor) fanHeads.instanceColor.needsUpdate = true;
  lifeGroup.add(fanTorsos, fanHeads);

  // -------------------------------------------------------------------------
  // 2. Fluttering Supporter Flags along Lower & Upper Tier Rails
  // -------------------------------------------------------------------------
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 4.4, 5);
  poleGeo.translate(0, 2.2, 0);
  const clothGeo = new THREE.PlaneGeometry(2.8, 1.45, 6, 1);
  clothGeo.translate(1.4, 3.65, 0); // anchored at pole edge u=0

  const poleMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.4, metalness: 0.6 });
  const clothMat = attachWaveShader(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.68,
      side: THREE.DoubleSide,
    }),
    uTime,
    'flag',
  );

  const flagEntries = [];
  const flagRings = [
    { rx: 56.8, rz: 76.8, y: 1.5, count: 24 },
    { rx: 92.8, rz: 111.8, y: 23.0, count: 28 },
  ];
  for (const ring of flagRings) {
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2;
      const lx = ring.rx * Math.cos(ang);
      const lz = ring.rz * Math.sin(ang);
      // Skip north tunnel opening
      if (ring.y < 5 && lz < -55 && Math.abs(lx) < 10) continue;
      // Skip scoreboard slots
      if (ring.y > 20 && Math.abs(lx) < 14 && Math.abs(lz) > 108) continue;
      flagEntries.push({
        lx,
        ly: ring.y,
        lz,
        yaw: -ang + Math.PI * 0.15,
        color: i % 3 === 0 ? 0x0c3b8a : i % 3 === 1 ? 0xf5c400 : 0xffffff,
      });
    }
  }

  const flagPoles = new THREE.InstancedMesh(poleGeo, poleMat, flagEntries.length);
  const flagCloths = new THREE.InstancedMesh(clothGeo, clothMat, flagEntries.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < flagEntries.length; i++) {
    const f = flagEntries[i];
    dummy.position.set(f.lx, f.ly, f.lz);
    dummy.rotation.set(0, f.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    flagPoles.setMatrixAt(i, dummy.matrix);
    flagCloths.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(f.color);
    flagCloths.setColorAt(i, colorTmp);
  }
  flagPoles.instanceMatrix.needsUpdate = true;
  flagCloths.instanceMatrix.needsUpdate = true;
  if (flagCloths.instanceColor) flagCloths.instanceColor.needsUpdate = true;
  lifeGroup.add(flagPoles, flagCloths);

  // -------------------------------------------------------------------------
  // 3. Twinkling Camera-Flash Sparkles across the stands (dusk / night!)
  // -------------------------------------------------------------------------
  const flashCount = 220;
  const flashPositions = new Float32Array(flashCount * 3);
  const flashPhases = new Float32Array(flashCount);
  for (let i = 0; i < flashCount; i++) {
    const tier = BOWL.tiers[Math.floor(rand() * BOWL.tiers.length)];
    const f = 0.12 + rand() * 0.78;
    const rx = tier.innerRx + (tier.outerRx - tier.innerRx) * f;
    const rz = tier.innerRz + (tier.outerRz - tier.innerRz) * f;
    const ang = rand() * Math.PI * 2;
    const lx = rx * Math.cos(ang);
    const lz = rz * Math.sin(ang);
    flashPositions[i * 3] = lx;
    flashPositions[i * 3 + 1] = tier.y0 + (tier.y1 - tier.y0) * f + 1.1;
    flashPositions[i * 3 + 2] = lz;
    flashPhases[i] = rand() * 12.0;
  }

  const flashGeo = new THREE.OctahedronGeometry(0.42, 0);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashes = new THREE.InstancedMesh(flashGeo, flashMat, flashCount);
  const flashZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const flashBaseMat = new THREE.Matrix4();
  for (let i = 0; i < flashCount; i++) {
    flashBaseMat.makeTranslation(
      flashPositions[i * 3],
      flashPositions[i * 3 + 1],
      flashPositions[i * 3 + 2],
    );
    flashes.setMatrixAt(i, flashBaseMat);
  }
  flashes.instanceMatrix.needsUpdate = true;
  lifeGroup.add(flashes);

  let nightBoost = 0.35;
  if (lights?.add) {
    lights.add((val) => {
      nightBoost = val;
    }, 1, 'stadium');
  }

  // -------------------------------------------------------------------------
  // 4. Live Match on Pitch: 22 Players + Referee + Arcing Ball + Shadow
  // -------------------------------------------------------------------------
  const players = [];
  const addPlayer = (team, role, baseX, baseZ, react, speed) => {
    const isHome = team === 'home';
    const isKeeper = role === 'gk';
    const isRef = team === 'ref';
    const skin = SKIN_TONES[players.length % SKIN_TONES.length];
    const rig = isRef
      ? createPlayerRig(0x18181b, 0x111827, 0x111827, skin, 0x141210)
      : isKeeper
        ? createPlayerRig(
          isHome ? 0x22c55e : 0x06b6d4,
          isHome ? 0x15803d : 0x0e7490,
          isHome ? 0x22c55e : 0x06b6d4,
          skin,
          0x141210,
        )
        : createPlayerRig(
          isHome ? 0xf5c400 : 0xdc2626,
          isHome ? 0x0c3b8a : 0xf8fafc,
          isHome ? 0xf5c400 : 0xdc2626,
          skin,
          0x141210,
        );
    rig.group.position.set(baseX, PITCH_Y, baseZ);
    lifeGroup.add(rig.group);
    players.push({
      rig,
      team,
      role,
      baseX,
      baseZ,
      react,
      speed,
      phase: players.length * 1.13,
      curX: baseX,
      curZ: baseZ,
    });
  };

  // Home — Kerala Blasters FC (defending North goal z=-52.5, attacking South z=+52.5)
  addPlayer('home', 'gk', 0, -50.2, 0.2, 1.0);
  addPlayer('home', 'def', -18, -32, 0.35, 1.0);
  addPlayer('home', 'def', -6, -34, 0.35, 0.95);
  addPlayer('home', 'def', 6, -34, 0.35, 0.95);
  addPlayer('home', 'def', 18, -32, 0.35, 1.0);
  addPlayer('home', 'mid', -20, -14, 0.55, 1.15);
  addPlayer('home', 'mid', -6, -12, 0.62, 1.2);
  addPlayer('home', 'mid', 8, -12, 0.58, 1.18);
  addPlayer('home', 'mid', 21, -14, 0.55, 1.12);
  addPlayer('home', 'fwd', -10, 8, 0.72, 1.3);
  addPlayer('home', 'fwd', 8, 12, 0.75, 1.32);

  // Away — Red & White (defending South goal z=+52.5, attacking North z=-52.5)
  addPlayer('away', 'gk', 0, 50.2, 0.2, 1.0);
  addPlayer('away', 'def', -18, 32, 0.35, 1.0);
  addPlayer('away', 'def', -6, 34, 0.35, 0.95);
  addPlayer('away', 'def', 6, 34, 0.35, 0.95);
  addPlayer('away', 'def', 18, 32, 0.35, 1.0);
  addPlayer('away', 'mid', -19, 14, 0.55, 1.15);
  addPlayer('away', 'mid', -7, 13, 0.6, 1.18);
  addPlayer('away', 'mid', 7, 13, 0.58, 1.2);
  addPlayer('away', 'mid', 20, 14, 0.55, 1.12);
  addPlayer('away', 'fwd', -9, -9, 0.72, 1.28);
  addPlayer('away', 'fwd', 9, -6, 0.74, 1.3);

  // Referee
  addPlayer('ref', 'mid', 8, 2, 0.42, 1.05);

  // Football + grounded shadow disc
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xfefefe, roughness: 0.35 }),
  );
  ball.castShadow = true;
  lifeGroup.add(ball);

  const ballShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 12),
    new THREE.MeshBasicMaterial({ color: 0x050a04, transparent: true, opacity: 0.42, depthWrite: false }),
  );
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.y = PITCH_Y + 0.025;
  lifeGroup.add(ballShadow);

  // Reusable scratch objects (ZERO allocation inside update!)
  const ballPos = { x: 0, y: PITCH_Y + 0.16, z: 0 };
  const tmpMat = new THREE.Matrix4();
  const tmpScale = new THREE.Vector3();
  const halfW = PITCH.width / 2 - 2.0;
  const halfL = PITCH.length / 2 - 2.5;

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------
  const update = (t = 0, _dt = 0.016, lightState = null) => {
    const time = Number.isFinite(t) ? t : 0;
    uTime.value = time;

    // 1. Update ball trajectory & grounded shadow
    sampleBall(time, ballPos);
    ball.position.set(ballPos.x, ballPos.y, ballPos.z);
    ball.rotation.set(time * 7.5, time * 4.2, 0);
    ballShadow.position.set(ballPos.x, PITCH_Y + 0.025, ballPos.z);
    const alt = Math.max(0, ballPos.y - (PITCH_Y + 0.16));
    const sScale = Math.max(0.45, 1.0 - alt * 0.08);
    ballShadow.scale.set(sScale, sScale, 1);
    ballShadow.material.opacity = Math.max(0.12, 0.42 - alt * 0.05);

    // 2. Update 22 footballers + referee
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      let tx;
      let tz;
      if (p.role === 'gk') {
        tx = Math.max(-4.8, Math.min(4.8, ballPos.x * 0.25));
        tz = p.baseZ + Math.sin(time * 1.4 + p.phase) * 0.6;
      } else {
        tx = p.baseX + (ballPos.x - p.baseX) * p.react * 0.55 + Math.sin(time * 1.1 * p.speed + p.phase) * 3.8;
        tz = p.baseZ + (ballPos.z - p.baseZ) * p.react * 0.65 + Math.cos(time * 0.9 * p.speed + p.phase) * 4.2;
        if (tx < -halfW) tx = -halfW;
        if (tx > halfW) tx = halfW;
        if (tz < -halfL) tz = -halfL;
        if (tz > halfL) tz = halfL;
      }

      const dx = tx - p.curX;
      const dz = tz - p.curZ;
      p.curX += dx * 0.16;
      p.curZ += dz * 0.16;
      p.rig.group.position.set(p.curX, PITCH_Y, p.curZ);

      // Face the ball smoothly
      p.rig.group.rotation.y = Math.atan2(ballPos.x - p.curX, ballPos.z - p.curZ);

      // Running stride limb swing
      const strideAmp = p.role === 'gk' ? 0.18 : 0.48;
      const swing = Math.sin(time * (p.role === 'gk' ? 3.2 : 6.8) * p.speed + p.phase) * strideAmp;
      p.rig.legL.rotation.x = swing;
      p.rig.legR.rotation.x = -swing;
      p.rig.armL.rotation.x = -swing * 0.72;
      p.rig.armR.rotation.x = swing * 0.72;
    }

    // 3. Camera-flash sparkles in the stands (brightest at dusk/night)
    const night = lightState && typeof lightState === 'object'
      ? Math.max(lightState.night ?? 0, lightState.monsoon ?? 0, nightBoost)
      : nightBoost;
    flashMat.opacity = 0.25 + night * 0.72;
    for (let i = 0; i < flashCount; i++) {
      const pulse = (time * 1.45 + flashPhases[i]) % 4.6;
      if (pulse < 0.14) {
        const s = 0.7 + (1 - pulse / 0.14) * 1.15;
        tmpMat.makeTranslation(
          flashPositions[i * 3],
          flashPositions[i * 3 + 1],
          flashPositions[i * 3 + 2],
        );
        tmpScale.set(s, s, s);
        tmpMat.scale(tmpScale);
        flashes.setMatrixAt(i, tmpMat);
      } else {
        flashes.setMatrixAt(i, flashZeroMat);
      }
    }
    flashes.instanceMatrix.needsUpdate = true;
  };

  // Run initial frame immediately so first render is alive
  update(0, 0.016, null);

  return { update };
}
