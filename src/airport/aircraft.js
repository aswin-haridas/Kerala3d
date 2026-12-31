/**
 * Procedural commercial airliners, parked COK apron fleet, ground service
 * equipment (GSE), and live animated Runway 09/27 takeoffs & landings for
 * Cochin International Airport (CIAL / COK), Nedumbassery.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AIRPORT_ANGLE,
  FIRE_STATION,
  HANGAR,
  RUNWAY,
  STANDS,
  toWorld as layoutToWorld,
} from './layout.js';

const DEG = Math.PI / 180;
const GROUND_Y = 0.08; // Matches runway/apron top surface

// ---------------------------------------------------------------------------
// DOM-safe canvas helper
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function fallbackTex(r, g, b) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Authentic Kerala & Gulf-inspired airline liveries
// ---------------------------------------------------------------------------
const LIVERIES = {
  indigo: {
    name: 'MALABAR',
    regNarrow: 'VT-IND',
    regWide: 'VT-MBL',
    fuselage: '#f6f8fc',
    belly: '#e6ecf5',
    primary: '#16267a',
    secondary: '#2d4ac7',
    accent: '#59a6ff',
    nose: '#16267a',
    tailBg: '#16267a',
    tailStripe: '#ffffff',
    tailAccent: '#59a6ff',
    winglet: '#16267a',
    nacelle: '#16267a',
    cheatline: true,
    cargo: false,
  },
  express: {
    name: 'KERALA EXPRESS',
    regNarrow: 'VT-EXP',
    regWide: 'VT-KEX',
    fuselage: '#fbfaf7',
    belly: '#eceae4',
    primary: '#e8521a',
    secondary: '#b91c1c',
    accent: '#f5b01e',
    nose: '#e8521a',
    tailBg: '#d93818',
    tailStripe: '#f5b01e',
    tailAccent: '#fff6e0',
    winglet: '#e8521a',
    nacelle: '#e8521a',
    cheatline: true,
    cargo: false,
  },
  flagship: {
    name: 'AIR BHARAT',
    regNarrow: 'VT-ABT',
    regWide: 'VT-COK',
    fuselage: '#faf7f2',
    belly: '#ddd7cd',
    primary: '#a8162c',
    secondary: '#6e0d1d',
    accent: '#d4a024',
    nose: '#fbfaf7',
    tailBg: '#8e1226',
    tailStripe: '#d4a024',
    tailAccent: '#fff1cc',
    winglet: '#a8162c',
    nacelle: '#faf7f2',
    cheatline: true,
    cargo: false,
  },
  gulf: {
    name: 'EMIRATE SKY',
    regNarrow: 'A6-ESK',
    regWide: 'A6-GLF',
    fuselage: '#f7f2e4',
    belly: '#e4dcc7',
    primary: '#9c1b28',
    secondary: '#17663b',
    accent: '#c89c32',
    nose: '#f7f2e4',
    tailBg: '#f7f2e4',
    tailStripe: '#c89c32',
    tailAccent: '#9c1b28',
    winglet: '#c89c32',
    nacelle: '#c89c32',
    cheatline: true,
    cargo: false,
  },
  sky: {
    name: 'COASTAL AIR',
    regNarrow: 'VT-SKY',
    regWide: 'VT-CST',
    fuselage: '#f4f7fa',
    belly: '#cfd9e2',
    primary: '#1675b8',
    secondary: '#0c2d54',
    accent: '#63b8e8',
    nose: '#0c2d54',
    tailBg: '#0c2d54',
    tailStripe: '#1675b8',
    tailAccent: '#90d5f5',
    winglet: '#1675b8',
    nacelle: '#c8d4de',
    cheatline: true,
    cargo: false,
  },
  arabian: {
    name: 'ARABIAN',
    regNarrow: 'A9-ARB',
    regWide: 'A9-DXB',
    fuselage: '#f7faf8',
    belly: '#dde6e3',
    primary: '#0d6e62',
    secondary: '#09473f',
    accent: '#d4aa38',
    nose: '#f7faf8',
    tailBg: '#0d6e62',
    tailStripe: '#d4aa38',
    tailAccent: '#ffffff',
    winglet: '#0d6e62',
    nacelle: '#0d6e62',
    cheatline: true,
    cargo: false,
  },
  cargo: {
    name: 'CIAL CARGO',
    regNarrow: 'VT-CRG',
    regWide: 'VT-CKC',
    fuselage: '#f0f2f5',
    belly: '#cfd4da',
    primary: '#113a6e',
    secondary: '#1d4ed8',
    accent: '#f0a518',
    nose: '#113a6e',
    tailBg: '#113a6e',
    tailStripe: '#f0a518',
    tailAccent: '#ffffff',
    winglet: '#f0a518',
    nacelle: '#113a6e',
    cheatline: true,
    cargo: true,
  },
};

// ---------------------------------------------------------------------------
// Airliner class specifications (exact ICAO alignment to layout.js STANDS)
// Model local frame: nose along -Z, tail along +Z, left wing -X, right wing +X
// ---------------------------------------------------------------------------
const SPECS = {
  wide: {
    length: 68.0,        // z from -34 (nose) to +34 (tail)
    radius: 3.1,
    gearHeight: 4.55,    // fuselage centerline height above tire contact
    wingSpanHalf: 31.0,  // total span 62 m (fits Code E 65 m)
    wingRootZ: -4.2,
    wingRootY: -1.65,
    wingRootChord: 12.2,
    wingTipChord: 2.35,
    wingSweep: 16.5,
    wingDihedral: 2.75,
    wingThicknessRoot: 1.55,
    wingThicknessTip: 0.28,
    wingletH: 2.6,
    engineSpanX: 9.8,
    engineZ: -7.8,
    engineY: -2.45,
    engineRadius: 1.85,
    engineLen: 5.5,
    hStabSpanHalf: 10.8,
    hStabRootZ: 24.4,
    hStabRootY: 0.5,
    hStabRootChord: 5.6,
    hStabTipChord: 1.9,
    hStabSweep: 6.2,
    hStabDihedral: 1.2,
    vFinBaseZ: 21.8,
    vFinBaseY: 1.9,
    vFinHeight: 11.4,
    vFinRootChord: 10.4,
    vFinTipChord: 3.2,
    vFinSweep: 7.4,
    noseGearZ: -26.8,
    noseWheelR: 0.55,
    mainGearX: 5.45,
    mainGearZ: 1.9,
    mainWheelR: 0.72,
    bogieAxles: 3,       // B777-class triple-tandem 6-wheel bogies
    winCount: 42,
    winStartV: 0.20,
    winEndV: 0.77,
    doorFracV: [0.16, 0.34, 0.56, 0.78],
    beaconTopZ: -8.0,
    beaconBotZ: -1.5,
  },
  narrow: {
    length: 37.6,        // z from -18.8 (nose) to +18.8 (tail)
    radius: 1.98,
    gearHeight: 3.35,
    wingSpanHalf: 17.5,  // total span 35 m (fits Code C 36 m)
    wingRootZ: -2.4,
    wingRootY: -1.02,
    wingRootChord: 6.4,
    wingTipChord: 1.35,
    wingSweep: 7.4,
    wingDihedral: 1.45,
    wingThicknessRoot: 0.85,
    wingThicknessTip: 0.16,
    wingletH: 2.35,
    engineSpanX: 5.75,
    engineZ: -4.2,
    engineY: -1.68,
    engineRadius: 1.08,
    engineLen: 3.4,
    hStabSpanHalf: 6.2,
    hStabRootZ: 13.8,
    hStabRootY: 0.35,
    hStabRootChord: 3.2,
    hStabTipChord: 1.15,
    hStabSweep: 3.3,
    hStabDihedral: 0.65,
    vFinBaseZ: 11.4,
    vFinBaseY: 1.25,
    vFinHeight: 6.8,
    vFinRootChord: 6.0,
    vFinTipChord: 1.9,
    vFinSweep: 4.5,
    noseGearZ: -14.1,
    noseWheelR: 0.38,
    mainGearX: 3.8,
    mainGearZ: 0.85,
    mainWheelR: 0.54,
    bogieAxles: 1,       // A320-class dual-wheel main bogie
    winCount: 28,
    winStartV: 0.21,
    winEndV: 0.75,
    doorFracV: [0.16, 0.77],
    beaconTopZ: -3.2,
    beaconBotZ: 0.6,
  },
};

// ---------------------------------------------------------------------------
// Procedural geometry builders (cached per class)
// ---------------------------------------------------------------------------
function normalizeGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

/**
 * Smooth multi-station lofted airfoil wing/stabilizer half.
 * Extends along `dir` (+1 right, -1 left) on X axis (or vertical fin when `vertical:true`).
 */
function buildAirfoilSurface({
  stations,
  vertical = false,
  side = 1,
}) {
  // Cambered NACA-inspired airfoil points (leading edge → upper → trailing → lower → leading)
  const unitProf = [
    [0.0, 0.0],
    [0.04, 0.042],
    [0.14, 0.072],
    [0.30, 0.076],
    [0.52, 0.058],
    [0.76, 0.030],
    [1.0, 0.002],
    [0.76, -0.018],
    [0.52, -0.028],
    [0.30, -0.030],
    [0.14, -0.028],
    [0.04, -0.022],
    [0.0, 0.0],
  ];
  const nP = unitProf.length;
  const nS = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < nS; s++) {
    const st = stations[s];
    const spanT = s / (nS - 1);
    for (let p = 0; p < nP; p++) {
      const [pu, pv] = unitProf[p];
      const z = st.leZ + pu * st.chord;
      const thick = pv * st.thick * 9.5; // normalized to unitProf peak ~0.076+0.030
      if (vertical) {
        positions.push(thick, st.span, z);
      } else {
        positions.push(side * st.span, st.y + thick, z);
      }
      uvs.push(pu, spanT);
    }
  }

  for (let s = 0; s < nS - 1; s++) {
    for (let p = 0; p < nP - 1; p++) {
      const a = s * nP + p;
      const b = (s + 1) * nP + p;
      const c = (s + 1) * nP + (p + 1);
      const d = s * nP + (p + 1);
      // Exact outward winding checked via right-hand cross products
      if (vertical || side < 0) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  // Tip cap
  const tipStart = (nS - 1) * nP;
  const stTip = stations[nS - 1];
  const tipCenterIdx = positions.length / 3;
  if (vertical) {
    positions.push(0, stTip.span, stTip.leZ + stTip.chord * 0.45);
  } else {
    positions.push(side * stTip.span, stTip.y, stTip.leZ + stTip.chord * 0.45);
  }
  uvs.push(0.5, 1);
  for (let p = 0; p < nP - 1; p++) {
    if (vertical || side < 0) {
      indices.push(tipCenterIdx, tipStart + p + 1, tipStart + p);
    } else {
      indices.push(tipCenterIdx, tipStart + p, tipStart + p + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildFuselageGeometry(spec) {
  const half = spec.length / 2;
  const r = spec.radius;
  // Lathe points from tailcone (-half) → nose tip (+half) so normals face OUTWARD;
  // rotateX(-PI/2) maps +Y → -Z (nose) and -Y → +Z (tail).
  // With default flipY=true on CanvasTexture: canvasY=0 → v=1 (nose), canvasY=H → v=0 (tail).
  const profile = [
    [0.0, -1.000],
    [0.11, -0.988],
    [0.27, -0.940],
    [0.50, -0.835],
    [0.72, -0.710],
    [0.88, -0.580],
    [0.97, -0.460],
    [1.00, -0.350],
    [1.00, 0.000],
    [1.00, 0.400],
    [1.00, 0.710],
    [0.99, 0.790],
    [0.95, 0.848],
    [0.86, 0.892],
    [0.72, 0.928],
    [0.52, 0.958],
    [0.32, 0.980],
    [0.14, 0.994],
    [0.0, 1.000],
  ];
  const pts = profile.map(([rf, yf]) => new THREE.Vector2(rf * r, yf * half));
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateX(-Math.PI / 2);
  // Gently lift tailcone slightly for authentic airliner keel upsweep
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const tTail = Math.max(0, (z - half * 0.36) / (half * 0.64));
    const tNose = Math.max(0, (-z - half * 0.72) / (half * 0.28));
    pos.setY(i, pos.getY(i) + tTail * tTail * r * 0.56 - tNose * tNose * r * 0.16);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildNacelleGeometry(spec) {
  const r = spec.engineRadius;
  const len = spec.engineLen;
  // Outer cowling shell (rear exhaust y=-0.52 → front intake y=+0.48, outward normals)
  // then inner intake wall descending (inward hollow normals).
  // rotateX(-PI/2) maps +Y → -Z (front intake), -Y → +Z (rear exhaust).
  const pts = [
    [0.66, -0.46],
    [0.68, -0.52],
    [0.84, -0.48],
    [0.98, -0.28],
    [1.04, 0.00],
    [1.02, 0.30],
    [0.96, 0.46],
    [0.88, 0.48],
    [0.76, 0.42],
    [0.76, -0.10],
    [0.66, -0.46],
  ].map(([rf, yf]) => new THREE.Vector2(rf * r, yf * len));
  const outer = new THREE.LatheGeometry(pts, 24);
  outer.rotateX(-Math.PI / 2);

  // Metallic intake lip torus ring at front (-Z)
  const lip = new THREE.TorusGeometry(r * 0.87, r * 0.09, 10, 24);
  lip.translate(0, 0, -len * 0.45);

  // Recessed dark fan disc & central spinner cone
  const fan = new THREE.CylinderGeometry(r * 0.78, r * 0.78, r * 0.12, 20);
  fan.rotateX(Math.PI / 2);
  fan.translate(0, 0, -len * 0.22);

  const spinner = new THREE.ConeGeometry(r * 0.24, r * 0.62, 16);
  spinner.rotateX(-Math.PI / 2);
  spinner.translate(0, 0, -len * 0.40);

  // Dark exhaust core cone extending out back (+Z)
  const exhaust = new THREE.ConeGeometry(r * 0.48, len * 0.42, 16);
  exhaust.rotateX(Math.PI / 2);
  exhaust.translate(0, 0, len * 0.56);

  return { outer, lip, fan, spinner, exhaust };
}

function buildGearGeometry(spec) {
  const strutParts = [];
  const tireParts = [];
  const rimParts = [];
  const yGround = -spec.gearHeight;

  const addWheel = (x, y, z, r, w) => {
    const tire = new THREE.CylinderGeometry(r, r, w, 14);
    tire.rotateZ(Math.PI / 2);
    tire.translate(x, y, z);
    tireParts.push(normalizeGeo(tire));

    const rim = new THREE.CylinderGeometry(r * 0.54, r * 0.54, w * 1.04, 10);
    rim.rotateZ(Math.PI / 2);
    rim.translate(x, y, z);
    rimParts.push(normalizeGeo(rim));
  };

  // Nose gear strut + twin wheels
  const nr = spec.noseWheelR;
  const nY = yGround + nr;
  const nStrutH = -spec.radius * 0.62 - nY;
  const nStrut = new THREE.CylinderGeometry(nr * 0.24, nr * 0.2, nStrutH, 8);
  nStrut.translate(0, nY + nStrutH / 2, spec.noseGearZ);
  strutParts.push(normalizeGeo(nStrut));

  const nBrace = new THREE.CylinderGeometry(nr * 0.14, nr * 0.14, nStrutH * 0.72, 6);
  nBrace.rotateX(0.45);
  nBrace.translate(0, nY + nStrutH * 0.55, spec.noseGearZ - nr * 0.75);
  strutParts.push(normalizeGeo(nBrace));

  const nAxle = new THREE.CylinderGeometry(nr * 0.16, nr * 0.16, nr * 1.45, 8);
  nAxle.rotateZ(Math.PI / 2);
  nAxle.translate(0, nY, spec.noseGearZ);
  strutParts.push(normalizeGeo(nAxle));

  addWheel(-nr * 0.58, nY, spec.noseGearZ, nr, nr * 0.5);
  addWheel(nr * 0.58, nY, spec.noseGearZ, nr, nr * 0.5);

  // Main landing gear (left & right bogies)
  const mr = spec.mainWheelR;
  const mY = yGround + mr;
  const mTopY = -spec.radius * 0.45;
  const mStrutH = mTopY - mY;
  const axleOffsets = spec.bogieAxles === 3
    ? [-mr * 2.25, 0, mr * 2.25]
    : [0];

  for (const side of [-1, 1]) {
    const gx = side * spec.mainGearX;
    const mStrut = new THREE.CylinderGeometry(mr * 0.28, mr * 0.24, mStrutH, 8);
    mStrut.translate(gx, mY + mStrutH / 2, spec.mainGearZ);
    strutParts.push(normalizeGeo(mStrut));

    const sideBrace = new THREE.CylinderGeometry(mr * 0.15, mr * 0.15, spec.mainGearX * 0.72, 6);
    sideBrace.rotateZ(side * 1.05);
    sideBrace.translate(gx - side * spec.mainGearX * 0.22, mY + mStrutH * 0.72, spec.mainGearZ);
    strutParts.push(normalizeGeo(sideBrace));

    if (spec.bogieAxles === 3) {
      const beam = new THREE.BoxGeometry(mr * 0.48, mr * 0.34, mr * 5.2);
      beam.translate(gx, mY, spec.mainGearZ);
      strutParts.push(normalizeGeo(beam));
    }

    for (const az of axleOffsets) {
      const ax = new THREE.CylinderGeometry(mr * 0.18, mr * 0.18, mr * 1.75, 8);
      ax.rotateZ(Math.PI / 2);
      ax.translate(gx, mY, spec.mainGearZ + az);
      strutParts.push(normalizeGeo(ax));

      addWheel(gx - mr * 0.72, mY, spec.mainGearZ + az, mr, mr * 0.62);
      addWheel(gx + mr * 0.72, mY, spec.mainGearZ + az, mr, mr * 0.62);
    }
  }

  return {
    struts: mergeGeometries(strutParts),
    tires: mergeGeometries(tireParts),
    rims: mergeGeometries(rimParts),
  };
}

function buildAirframeGeometries(sizeKey) {
  const s = SPECS[sizeKey];
  const fuselage = buildFuselageGeometry(s);

  // Belly wing-box fairing
  const fairingLen = s.wingRootChord * 1.65;
  const fairing = new RoundedBoxGeometry(s.radius * 1.82, s.radius * 0.68, fairingLen, 2, s.radius * 0.28);
  fairing.translate(0, -s.radius * 0.80, s.wingRootZ + s.wingRootChord * 0.34);

  // Swept wings + winglets + flap-track fairings
  const wingParts = [];
  const wingletParts = [];
  const flapParts = [];

  for (const side of [-1, 1]) {
    const stations = [
      { span: s.radius * 0.72, y: s.wingRootY, leZ: s.wingRootZ, chord: s.wingRootChord, thick: s.wingThicknessRoot },
      { span: s.wingSpanHalf * 0.34, y: s.wingRootY + s.wingDihedral * 0.3, leZ: s.wingRootZ + s.wingSweep * 0.34, chord: s.wingRootChord * 0.64, thick: s.wingThicknessRoot * 0.62 },
      { span: s.wingSpanHalf * 0.70, y: s.wingRootY + s.wingDihedral * 0.68, leZ: s.wingRootZ + s.wingSweep * 0.70, chord: s.wingRootChord * 0.38, thick: s.wingThicknessRoot * 0.36 },
      { span: s.wingSpanHalf, y: s.wingRootY + s.wingDihedral, leZ: s.wingRootZ + s.wingSweep, chord: s.wingTipChord, thick: s.wingThicknessTip },
    ];
    wingParts.push(normalizeGeo(buildAirfoilSurface({ stations, side })));

    // Upturned sharklet/winglet
    const tipZ = s.wingRootZ + s.wingSweep;
    const tipY = s.wingRootY + s.wingDihedral;
    const wStations = [
      { span: s.wingSpanHalf, y: tipY, leZ: tipZ + s.wingTipChord * 0.08, chord: s.wingTipChord * 0.9, thick: s.wingThicknessTip * 0.8 },
      { span: s.wingSpanHalf + s.wingletH * 0.24, y: tipY + s.wingletH * 0.55, leZ: tipZ + s.wingTipChord * 0.45, chord: s.wingTipChord * 0.56, thick: s.wingThicknessTip * 0.55 },
      { span: s.wingSpanHalf + s.wingletH * 0.38, y: tipY + s.wingletH, leZ: tipZ + s.wingTipChord * 0.78, chord: s.wingTipChord * 0.32, thick: s.wingThicknessTip * 0.38 },
    ];
    wingletParts.push(normalizeGeo(buildAirfoilSurface({ stations: wStations, side })));

    // Underwing flap-track fairings (canoes)
    const flapFracs = sizeKey === 'wide' ? [0.22, 0.38, 0.54, 0.70] : [0.24, 0.44, 0.64];
    for (const f of flapFracs) {
      const fx = side * s.wingSpanHalf * f;
      const fy = s.wingRootY + s.wingDihedral * f - s.wingThicknessRoot * (0.28 - f * 0.16);
      const chordAtF = s.wingRootChord * (1 - f * 0.78);
      const fz = s.wingRootZ + s.wingSweep * f + chordAtF * 0.86;
      const podLen = chordAtF * 0.48;
      const pod = new THREE.CapsuleGeometry(s.radius * 0.075, podLen, 4, 8);
      pod.rotateX(Math.PI / 2);
      pod.translate(fx, fy, fz);
      flapParts.push(normalizeGeo(pod));
    }

    // Engine pylon connecting nacelle to underside of wing
    const py = new THREE.BoxGeometry(s.engineRadius * 0.28, s.engineRadius * 1.1, s.engineLen * 0.82);
    py.rotateX(-0.08);
    py.translate(side * s.engineSpanX, s.engineY + s.engineRadius * 0.95, s.engineZ + s.engineLen * 0.18);
    wingParts.push(normalizeGeo(py));
  }

  // Horizontal stabilizers
  const hStabParts = [];
  for (const side of [-1, 1]) {
    const stations = [
      { span: s.radius * 0.28, y: s.hStabRootY, leZ: s.hStabRootZ, chord: s.hStabRootChord, thick: s.wingThicknessRoot * 0.44 },
      { span: s.hStabSpanHalf, y: s.hStabRootY + s.hStabDihedral, leZ: s.hStabRootZ + s.hStabSweep, chord: s.hStabTipChord, thick: s.wingThicknessTip * 0.8 },
    ];
    hStabParts.push(normalizeGeo(buildAirfoilSurface({ stations, side })));
  }

  // Vertical tailfin
  const vFin = buildAirfoilSurface({
    vertical: true,
    stations: [
      { span: s.vFinBaseY, leZ: s.vFinBaseZ, chord: s.vFinRootChord, thick: s.wingThicknessRoot * 0.62 },
      { span: s.vFinBaseY + s.vFinHeight * 0.55, leZ: s.vFinBaseZ + s.vFinSweep * 0.55, chord: s.vFinRootChord * 0.58, thick: s.wingThicknessRoot * 0.36 },
      { span: s.vFinBaseY + s.vFinHeight, leZ: s.vFinBaseZ + s.vFinSweep, chord: s.vFinTipChord, thick: s.wingThicknessTip * 0.95 },
    ],
  });

  // Dorsal tail fillet
  const fillet = new THREE.BoxGeometry(s.radius * 0.24, s.radius * 0.32, s.vFinRootChord * 0.42);
  fillet.rotateX(0.35);
  fillet.translate(0, s.vFinBaseY + s.radius * 0.1, s.vFinBaseZ - s.vFinRootChord * 0.08);

  const nacelle = buildNacelleGeometry(s);
  const gear = buildGearGeometry(s);

  return {
    fuselage,
    fairing,
    wings: mergeGeometries(wingParts),
    winglets: mergeGeometries(wingletParts),
    flapFairings: mergeGeometries(flapParts),
    hStabs: mergeGeometries(hStabParts),
    vFin,
    fillet,
    nacelle,
    gear,
  };
}

// ---------------------------------------------------------------------------
// Procedural CanvasTextures for liveries (fuselage + vertical tailfin + fan)
// ---------------------------------------------------------------------------
function makeFuselageTexture(livery, sizeKey) {
  const s = SPECS[sizeKey];
  const W = 512;
  const H = 1024;
  const canvas = makeCanvas(W, H);
  if (!canvas) return fallbackTex(245, 245, 245);
  const ctx = canvas.getContext('2d');

  // Base white/cream fuselage
  ctx.fillStyle = livery.fuselage;
  ctx.fillRect(0, 0, W, H);

  // Subtle shaded lower belly (around u = 0.5)
  const bellyGrad = ctx.createLinearGradient(W * 0.3, 0, W * 0.7, 0);
  bellyGrad.addColorStop(0, livery.fuselage);
  bellyGrad.addColorStop(0.25, livery.belly);
  bellyGrad.addColorStop(0.5, livery.belly);
  bellyGrad.addColorStop(0.75, livery.belly);
  bellyGrad.addColorStop(1, livery.fuselage);
  ctx.fillStyle = bellyGrad;
  ctx.fillRect(W * 0.30, 0, W * 0.40, H);

  // Nosecone radome paint (v = 0..0.065)
  ctx.fillStyle = livery.nose;
  ctx.fillRect(0, 0, W, H * 0.062);

  // Cheatline stripes along port (u=0.75) and starboard (u=0.25)
  if (livery.cheatline) {
    const drawSide = (uCenter, isPort) => {
      const cx = uCenter * W;
      const bandShift = isPort ? -W * 0.018 : W * 0.018;
      // Primary stripe
      ctx.fillStyle = livery.primary;
      ctx.fillRect(cx + bandShift - W * 0.016, H * 0.14, W * 0.022, H * 0.70);
      // Thin gold/accent trim
      ctx.fillStyle = livery.accent;
      ctx.fillRect(cx + bandShift + (isPort ? -W * 0.026 : W * 0.010), H * 0.14, W * 0.008, H * 0.70);
      // Swept tail color belly sweep
      ctx.fillStyle = livery.primary;
      ctx.beginPath();
      ctx.moveTo(cx + (isPort ? -W * 0.06 : W * 0.06), H * 0.72);
      ctx.lineTo(cx + (isPort ? W * 0.06 : -W * 0.06), H * 0.90);
      ctx.lineTo(cx + (isPort ? W * 0.08 : -W * 0.08), H);
      ctx.lineTo(cx + (isPort ? -W * 0.08 : W * 0.08), H);
      ctx.closePath();
      ctx.fill();
    };
    drawSide(0.75, true);
    drawSide(0.25, false);
  }

  // Cabin window rows & passenger doors along both sides
  const drawCabinSide = (uCenter, isPort) => {
    const winX = uCenter * W + (isPort ? W * 0.022 : -W * 0.022);
    const doorX = uCenter * W + (isPort ? W * 0.016 : -W * 0.016);
    if (!livery.cargo) {
      ctx.fillStyle = '#182b3a';
      const step = ((s.winEndV - s.winStartV) * H) / s.winCount;
      for (let i = 0; i < s.winCount; i++) {
        const y = s.winStartV * H + i * step;
        // Skip small gap for overwing exits / doors
        if (s.doorFracV.some((dv) => Math.abs(y / H - dv) < 0.014)) continue;
        ctx.fillRect(winX - 4, y - 3, 9, 6);
      }
    }
    // Passenger doors (subtle dark seam outline)
    ctx.strokeStyle = 'rgba(40,48,58,0.65)';
    ctx.lineWidth = 2;
    for (const dv of s.doorFracV) {
      const dy = dv * H;
      ctx.strokeRect(doorX - 18, dy - 8, 36, 16);
    }

    // Airline title above forward windows (oriented nose→tail reading!)
    ctx.save();
    const titleU = uCenter * W + (isPort ? W * 0.068 : -W * 0.068);
    ctx.translate(titleU, H * 0.28);
    ctx.rotate(isPort ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = livery.primary;
    ctx.font = '700 28px "Inter", "Helvetica Neue", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(livery.name, 0, 0);
    ctx.restore();

    // Registration code aft of wing
    ctx.save();
    const regU = uCenter * W + (isPort ? W * 0.044 : -W * 0.044);
    ctx.translate(regU, H * 0.80);
    ctx.rotate(isPort ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = '#334155';
    ctx.font = '600 16px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sizeKey === 'wide' ? livery.regWide : livery.regNarrow, 0, 0);
    ctx.restore();
  };
  drawCabinSide(0.75, true);
  drawCabinSide(0.25, false);

  // Dark cockpit windshield wrap around top crown (u = 0 / 1, v = 0.095..0.125)
  ctx.fillStyle = '#112230';
  const drawCockpitBand = (x0, x1) => {
    ctx.fillRect(x0, H * 0.092, x1 - x0, H * 0.028);
    ctx.strokeStyle = livery.fuselage;
    ctx.lineWidth = 3;
    for (let px = x0; px <= x1; px += 22) {
      ctx.beginPath();
      ctx.moveTo(px, H * 0.092);
      ctx.lineTo(px, H * 0.120);
      ctx.stroke();
    }
  };
  drawCockpitBand(0, W * 0.13);
  drawCockpitBand(W * 0.87, W);

  // Subtle fuselage panel seam lines
  ctx.strokeStyle = 'rgba(100,116,139,0.16)';
  ctx.lineWidth = 1;
  for (let y = H * 0.16; y < H * 0.88; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = true; // Matches reversed Lathe profile: canvasY=0 → v=1 (nose), canvasY=H → v=0 (tail)
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeTailTexture(livery) {
  const W = 256;
  const H = 256;
  const canvas = makeCanvas(W, H);
  if (!canvas) return fallbackTex(150, 30, 40);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = livery.tailBg;
  ctx.fillRect(0, 0, W, H);

  // Diagonal dynamic sweep stripes
  ctx.fillStyle = livery.tailStripe;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.65);
  ctx.lineTo(W, H * 0.15);
  ctx.lineTo(W, H * 0.34);
  ctx.lineTo(0, H * 0.85);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = livery.tailAccent;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.88);
  ctx.lineTo(W, H * 0.38);
  ctx.lineTo(W, H * 0.48);
  ctx.lineTo(0, H * 0.98);
  ctx.closePath();
  ctx.fill();

  // Stylized circular emblem (tail logo)
  ctx.fillStyle = livery.tailAccent;
  ctx.beginPath();
  ctx.arc(W * 0.46, H * 0.50, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = livery.tailBg;
  ctx.beginPath();
  ctx.arc(W * 0.46, H * 0.50, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = livery.tailStripe;
  ctx.beginPath();
  ctx.moveTo(W * 0.34, H * 0.54);
  ctx.quadraticCurveTo(W * 0.46, H * 0.30, W * 0.62, H * 0.46);
  ctx.quadraticCurveTo(W * 0.48, H * 0.49, W * 0.34, H * 0.54);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFanTexture() {
  const S = 128;
  const canvas = makeCanvas(S, S);
  if (!canvas) return fallbackTex(24, 28, 32);
  const ctx = canvas.getContext('2d');
  const cx = S / 2;
  const cy = S / 2;

  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, S, S);

  // Dark titanium fan blades radiating out
  const blades = 22;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, 0, S * 0.46);
    g.addColorStop(0, '#1a2028');
    g.addColorStop(0.6, '#39414c');
    g.addColorStop(1, '#1c222a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-2, 10);
    ctx.lineTo(5, 10);
    ctx.lineTo(9, S * 0.46);
    ctx.lineTo(-4, S * 0.46);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // White spiral spinner mark center hint
  ctx.fillStyle = '#15181d';
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Soft puff texture for arrival touchdown tire smoke
// ---------------------------------------------------------------------------
function makeSmokeTexture() {
  const S = 64;
  const canvas = makeCanvas(S, S);
  if (!canvas) return fallbackTex(230, 232, 235);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(248,250,252,0.82)');
  g.addColorStop(0.55, 'rgba(235,240,245,0.42)');
  g.addColorStop(1, 'rgba(230,235,240,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------
export function buildAircraft({
  group,
  addCollider,
  lights,
  toWorld = layoutToWorld,
  localAngle = AIRPORT_ANGLE,
}) {
  const fleetGroup = new THREE.Group();
  fleetGroup.name = 'airport-aircraft';
  group.add(fleetGroup);

  const gseGroup = new THREE.Group();
  gseGroup.name = 'airport-gse';
  group.add(gseGroup);

  // Shared PBR materials
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xe2e6eb, roughness: 0.34, metalness: 0.25 });
  const fairingMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.38, metalness: 0.18 });
  const lipMetalMat = new THREE.MeshStandardMaterial({ color: 0xdde3ea, roughness: 0.16, metalness: 0.92 });
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.42, metalness: 0.78 });
  const fanMat = new THREE.MeshStandardMaterial({ map: makeFanTexture(), roughness: 0.4, metalness: 0.5 });
  const strutMat = new THREE.MeshStandardMaterial({ color: 0xb9c1c9, roughness: 0.32, metalness: 0.72 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.92, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd4dae0, roughness: 0.24, metalness: 0.85 });

  // Cached airframe geometries (narrow & wide)
  const geoCache = {
    wide: buildAirframeGeometries('wide'),
    narrow: buildAirframeGeometries('narrow'),
  };

  // Cached livery material sets
  const liveryMats = new Map();
  const getLiveryMats = (liveryKey, sizeKey) => {
    const cacheKey = `${liveryKey}:${sizeKey}`;
    if (!liveryMats.has(cacheKey)) {
      const liv = LIVERIES[liveryKey] ?? LIVERIES.indigo;
      liveryMats.set(cacheKey, {
        fuselage: new THREE.MeshStandardMaterial({
          map: makeFuselageTexture(liv, sizeKey),
          roughness: 0.24,
          metalness: 0.18,
        }),
        tail: new THREE.MeshStandardMaterial({
          map: makeTailTexture(liv),
          roughness: 0.28,
          metalness: 0.16,
        }),
        winglet: new THREE.MeshStandardMaterial({
          color: liv.winglet,
          roughness: 0.3,
          metalness: 0.2,
        }),
        nacelle: new THREE.MeshStandardMaterial({
          color: liv.nacelle,
          roughness: 0.28,
          metalness: 0.28,
        }),
      });
    }
    return liveryMats.get(cacheKey);
  };

  // Shared aviation light geometries & materials
  const navBulbGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const strobeBulbGeo = new THREE.SphereGeometry(0.42, 8, 6);
  const beaconBulbGeo = new THREE.SphereGeometry(0.32, 8, 6);
  const landingBulbGeo = new THREE.SphereGeometry(0.42, 8, 6);
  const landingBeamGeo = new THREE.ConeGeometry(2.5, 24, 12, 1, true);
  landingBeamGeo.rotateX(Math.PI / 2); // apex at 0, flare forward toward -Z
  landingBeamGeo.translate(0, 0, -12);

  const navRedMat = new THREE.MeshBasicMaterial({ color: 0xff2626 });
  const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22e55a });
  const navWhiteMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, transparent: true, opacity: 0.2 });
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0 });
  const landingMat = new THREE.MeshBasicMaterial({ color: 0xfff5d1, transparent: true, opacity: 0.85 });
  const landingBeamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  // Track dynamic beacons/strobes for static vs flying aircraft
  const staticBeacons = [];
  const createAirliner = (sizeKey, liveryKey, { isFlying = false, castShadow = true } = {}) => {
    const s = SPECS[sizeKey];
    const g = geoCache[sizeKey];
    const lm = getLiveryMats(liveryKey, sizeKey);

    const ac = new THREE.Group();
    ac.rotation.order = 'YXZ';

    const fuselage = new THREE.Mesh(g.fuselage, lm.fuselage);
    fuselage.castShadow = castShadow;
    fuselage.receiveShadow = true;
    ac.add(fuselage);

    const fairing = new THREE.Mesh(g.fairing, fairingMat);
    ac.add(fairing);

    const wings = new THREE.Mesh(g.wings, wingMat);
    wings.castShadow = castShadow;
    wings.receiveShadow = true;
    ac.add(wings);

    ac.add(new THREE.Mesh(g.winglets, lm.winglet));
    ac.add(new THREE.Mesh(g.flapFairings, fairingMat));
    ac.add(new THREE.Mesh(g.hStabs, wingMat));

    const vFin = new THREE.Mesh(g.vFin, lm.tail);
    vFin.castShadow = castShadow;
    ac.add(vFin);
    ac.add(new THREE.Mesh(g.fillet, fairingMat));

    // Twin underwing turbofan engines
    for (const side of [-1, 1]) {
      const eng = new THREE.Group();
      eng.position.set(side * s.engineSpanX, s.engineY, s.engineZ);
      eng.add(
        new THREE.Mesh(g.nacelle.outer, lm.nacelle),
        new THREE.Mesh(g.nacelle.lip, lipMetalMat),
        new THREE.Mesh(g.nacelle.fan, fanMat),
        new THREE.Mesh(g.nacelle.spinner, exhaustMat),
        new THREE.Mesh(g.nacelle.exhaust, exhaustMat),
      );
      ac.add(eng);
    }

    // Retractable landing gear group
    const gearGroup = new THREE.Group();
    gearGroup.add(
      new THREE.Mesh(g.gear.struts, strutMat),
      new THREE.Mesh(g.gear.tires, tireMat),
      new THREE.Mesh(g.gear.rims, rimMat),
    );
    ac.add(gearGroup);

    // Wingtip nav lights & strobes
    const tipZ = s.wingRootZ + s.wingSweep + s.wingTipChord * 0.25;
    const tipY = s.wingRootY + s.wingDihedral;
    const leftNav = new THREE.Mesh(navBulbGeo, navRedMat);
    leftNav.position.set(-s.wingSpanHalf - 0.1, tipY, tipZ);
    const rightNav = new THREE.Mesh(navBulbGeo, navGreenMat);
    rightNav.position.set(s.wingSpanHalf + 0.1, tipY, tipZ);
    const tailNav = new THREE.Mesh(navBulbGeo, navWhiteMat);
    tailNav.position.set(0, s.radius * 0.56, s.length * 0.49);
    ac.add(leftNav, rightNav, tailNav);

    const topBeacon = new THREE.Mesh(beaconBulbGeo, isFlying ? beaconMat.clone() : beaconMat);
    topBeacon.position.set(0, s.radius * 1.02, s.beaconTopZ);
    const botBeacon = new THREE.Mesh(beaconBulbGeo, topBeacon.material);
    botBeacon.position.set(0, -s.radius * 1.02, s.beaconBotZ);
    ac.add(topBeacon, botBeacon);

    let strobeLeft = null;
    let strobeRight = null;
    let landingRootL = null;
    let landingRootR = null;
    let landingBeam = null;

    if (isFlying) {
      const fStrobeMat = strobeMat.clone();
      strobeLeft = new THREE.Mesh(strobeBulbGeo, fStrobeMat);
      strobeLeft.position.set(-s.wingSpanHalf - 0.2, tipY + 0.05, tipZ + 0.35);
      strobeRight = new THREE.Mesh(strobeBulbGeo, fStrobeMat);
      strobeRight.position.set(s.wingSpanHalf + 0.2, tipY + 0.05, tipZ + 0.35);
      ac.add(strobeLeft, strobeRight);

      const fLandMat = landingMat.clone();
      landingRootL = new THREE.Mesh(landingBulbGeo, fLandMat);
      landingRootL.position.set(-s.radius * 1.25, s.wingRootY, s.wingRootZ - 0.3);
      landingRootR = new THREE.Mesh(landingBulbGeo, fLandMat);
      landingRootR.position.set(s.radius * 1.25, s.wingRootY, s.wingRootZ - 0.3);
      landingBeam = new THREE.Mesh(landingBeamGeo, landingBeamMat.clone());
      landingBeam.position.set(0, s.wingRootY - 0.3, s.wingRootZ - 1.5);
      ac.add(landingRootL, landingRootR, landingBeam);
    } else {
      staticBeacons.push(topBeacon);
    }

    return {
      group: ac,
      gearGroup,
      spec: s,
      beaconMat: topBeacon.material,
      strobeMat: strobeLeft ? strobeLeft.material : null,
      landingMat: landingRootL ? landingRootL.material : null,
      landingBeam,
    };
  };

  // Register subtle nav light glow boost at night
  if (lights?.add) {
    lights.add((val) => {
      landingBeamMat.opacity = 0.06 + val * 0.16;
    }, 1, 'runway');
  }

  // Helper to convert local box → world collider for grid.js
  const addLocalCollider = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld(cx, cz);
    addCollider({
      x: w.x,
      z: w.z,
      hw: (x1 - x0) / 2,
      hd: (z1 - z0) / 2,
      r: -localAngle + extraRot,
    });
  };

  // -------------------------------------------------------------------------
  // 1. Parked Fleet at Stands (exact nose-to-stop-bar alignment!)
  // -------------------------------------------------------------------------
  const standById = new Map(STANDS.map((st) => [st.id, st]));

  const PARKED_ASSIGNMENTS = [
    // Terminal 3 International (wide-body docked cleanly to aerobridges)
    { id: 'T3-1', livery: 'flagship', size: 'wide' },
    { id: 'T3-2', livery: 'gulf', size: 'wide' },
    { id: 'T3-3', livery: 'sky', size: 'wide' },
    { id: 'T3-4', livery: 'flagship', size: 'wide' },
    { id: 'T3-5', livery: 'arabian', size: 'wide' },
    { id: 'T3-6', livery: 'gulf', size: 'wide' },

    // Terminal 1 Domestic (narrow-body; T1-4 left open for realism)
    { id: 'T1-1', livery: 'indigo', size: 'narrow' },
    { id: 'T1-2', livery: 'express', size: 'narrow' },
    { id: 'T1-3', livery: 'indigo', size: 'narrow' },
    { id: 'T1-5', livery: 'sky', size: 'narrow' },
    { id: 'T1-6', livery: 'express', size: 'narrow' },

    // Remote & Cargo stands (R-2 & R-5 left open)
    { id: 'R-1', livery: 'indigo', size: 'narrow' },
    { id: 'R-3', livery: 'arabian', size: 'narrow' },
    { id: 'R-4', livery: 'cargo', size: 'wide' },
    { id: 'R-6', livery: 'express', size: 'narrow' },
  ];

  for (const item of PARKED_ASSIGNMENTS) {
    const st = standById.get(item.id);
    if (!st) continue;
    const spec = SPECS[item.size];
    const ac = createAirliner(item.size, item.livery, { isFlying: false, castShadow: true });
    // Align aircraft nose tip EXACTLY to stand.noseZ so aerobridges meet L1 door cleanly
    const centerZ = st.noseZ + spec.length / 2;
    ac.group.position.set(st.lx, GROUND_Y + spec.gearHeight, centerZ);
    ac.group.rotation.y = st.yaw;
    fleetGroup.add(ac.group);

    // Compact fuselage collider so apron service road behind noses remains drivable
    addLocalCollider(
      st.lx - spec.radius * 1.15,
      st.lx + spec.radius * 1.15,
      st.noseZ + 1.5,
      st.noseZ + spec.length - 1.5,
    );
  }

  // Maintenance aircraft parked cleanly on hangar pad outside HANGAR south doors
  {
    const mSpec = SPECS.narrow;
    const mx = (HANGAR.x0 + HANGAR.x1) / 2; // 1050
    const mNoseZ = HANGAR.z1 + 26;          // -334 (26 m outside hangar doors at -360)
    const mAc = createAirliner('narrow', 'indigo', { isFlying: false, castShadow: true });
    mAc.group.position.set(mx, GROUND_Y + mSpec.gearHeight, mNoseZ + mSpec.length / 2);
    mAc.group.rotation.y = 0;
    fleetGroup.add(mAc.group);
    addLocalCollider(mx - mSpec.radius * 1.15, mx + mSpec.radius * 1.15, mNoseZ + 1.5, mNoseZ + mSpec.length - 1.5);
  }

  // -------------------------------------------------------------------------
  // 2. Ground Service Equipment (GSE) — matched to Kerala3d vehicle style
  // -------------------------------------------------------------------------
  const gseYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.34, metalness: 0.2 });
  const gseWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.36, metalness: 0.14 });
  const gseRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3, metalness: 0.22 });
  const gseLime = new THREE.MeshStandardMaterial({ color: 0xc4e822, roughness: 0.35, metalness: 0.12 });
  const gseBlue = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.42, metalness: 0.18 });
  const gseDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 });
  const gseGlass = new THREE.MeshStandardMaterial({ color: 0x0f2534, roughness: 0.1, metalness: 0.5 });
  const gseAmber = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  const makeCheckeredMat = () => {
    const c = makeCanvas(128, 64);
    if (!c) return gseYellow;
    const ctx = c.getContext('2d');
    const sz = 16;
    for (let y = 0; y < 64; y += sz) {
      for (let x = 0; x < 128; x += sz) {
        ctx.fillStyle = ((x / sz + y / sz) % 2 === 0) ? '#facc15' : '#111827';
        ctx.fillRect(x, y, sz, sz);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.15 });
  };
  const checkeredMat = makeCheckeredMat();

  const wheelGeoSmall = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 10);
  wheelGeoSmall.rotateZ(Math.PI / 2);
  const wheelGeoBig = new THREE.CylinderGeometry(0.56, 0.56, 0.38, 12);
  wheelGeoBig.rotateZ(Math.PI / 2);

  const addGseWheels = (parent, positions, big = false) => {
    const geo = big ? wheelGeoBig : wheelGeoSmall;
    const y = big ? 0.56 : 0.36;
    for (const [wx, wz] of positions) {
      const m = new THREE.Mesh(geo, tireMat);
      m.position.set(wx, y, wz);
      parent.add(m);
    }
  };

  const amberBeacons = [];

  const createPushbackTug = (mat = gseYellow) => {
    const g = new THREE.Group();
    const chassis = new THREE.Mesh(new RoundedBoxGeometry(2.3, 0.78, 4.4, 2, 0.16), mat);
    chassis.position.set(0, 0.76, 0);
    chassis.castShadow = true;
    const cab = new THREE.Mesh(new RoundedBoxGeometry(1.85, 0.9, 1.9, 2, 0.12), mat);
    cab.position.set(0, 1.5, -0.55);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.55, 1.6), gseGlass);
    glass.position.set(0, 1.55, -0.55);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 8), gseAmber.clone());
    beacon.position.set(0, 2.06, -0.55);
    amberBeacons.push(beacon.material);
    const towBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 2.2), gseDark);
    towBar.position.set(0, 0.42, 3.0);
    addGseWheels(g, [[-1.08, 1.35], [1.08, 1.35], [-1.08, -1.35], [1.08, -1.35]]);
    g.add(chassis, cab, glass, beacon, towBar);
    return g;
  };

  const createBaggageTrain = () => {
    const g = new THREE.Group();
    // Tow tractor
    const tractor = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.95, 2.6, 2, 0.12), gseWhite);
    tractor.position.set(0, 0.82, -5.0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.85, 1.4), gseGlass);
    cab.position.set(0, 1.58, -5.0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 1.65), gseYellow);
    roof.position.set(0, 2.05, -5.0);
    g.add(tractor, cab, roof);
    addGseWheels(g, [[-0.7, -4.1], [0.7, -4.1], [-0.7, -5.9], [0.7, -5.9]]);

    // 3 linked baggage carts
    for (let i = 0; i < 3; i++) {
      const cz = -1.2 + i * 3.4;
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.24, 2.7), gseDark);
      bed.position.set(0, 0.56, cz);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.68, 1.15, 2.62), i % 2 === 0 ? gseBlue : gseWhite);
      canopy.position.set(0, 1.24, cz);
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.8), gseDark);
      tongue.position.set(0, 0.5, cz - 1.65);
      g.add(bed, canopy, tongue);
      addGseWheels(g, [[-0.76, cz - 0.85], [0.76, cz - 0.85], [-0.76, cz + 0.85], [0.76, cz + 0.85]]);
    }
    return g;
  };

  const createFuelBowser = () => {
    const g = new THREE.Group();
    const cab = new THREE.Mesh(new RoundedBoxGeometry(2.35, 1.9, 2.4, 2, 0.14), gseWhite);
    cab.position.set(0, 1.48, -3.5);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.72, 0.15), gseGlass);
    glass.position.set(0, 1.88, -4.66);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.4, 9.2), gseDark);
    chassis.position.set(0, 0.72, 0.2);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 6.2, 16), gseWhite);
    tank.rotation.x = Math.PI / 2;
    tank.scale.set(1.05, 1, 0.82);
    tank.position.set(0, 1.88, 1.35);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.24, 0.9, 16), gseRed);
    stripe.rotation.x = Math.PI / 2;
    stripe.scale.set(1.05, 1, 0.82);
    stripe.position.set(0, 1.88, 1.35);
    addGseWheels(g, [
      [-1.08, -3.4], [1.08, -3.4],
      [-1.08, 1.4], [1.08, 1.4],
      [-1.08, 3.0], [1.08, 3.0],
    ], false);
    g.add(cab, glass, chassis, tank, stripe);
    return g;
  };

  const createBoardingStairs = () => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 5.6), gseWhite);
    base.position.set(0, 0.65, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.2, 1.8), gseWhite);
    cab.position.set(0, 1.42, 1.75);
    const stairs = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.42, 5.8), gseBlue);
    stairs.position.set(0, 2.3, -0.45);
    stairs.rotation.x = 0.54;
    const plat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.25, 1.6), gseWhite);
    plat.position.set(0, 3.85, -3.3);
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 5.8), gseWhite);
    railL.position.set(-0.78, 2.95, -0.45);
    railL.rotation.x = 0.54;
    const railR = railL.clone();
    railR.position.x = 0.78;
    addGseWheels(g, [[-0.96, 1.7], [0.96, 1.7], [-0.96, -1.7], [0.96, -1.7]]);
    g.add(base, cab, stairs, plat, railL, railR);
    return g;
  };

  const createFollowMeVan = () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(2.05, 1.62, 4.6, 2, 0.16), checkeredMat);
    body.position.set(0, 1.18, 0);
    const roofBar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.2, 0.34), gseAmber.clone());
    roofBar.position.set(0, 2.1, -0.2);
    amberBeacons.push(roofBar.material);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.58, 0.12), gseGlass);
    glass.position.set(0, 1.56, -2.28);
    addGseWheels(g, [[-0.96, 1.35], [0.96, 1.35], [-0.96, -1.35], [0.96, -1.35]]);
    g.add(body, roofBar, glass);
    return g;
  };

  const createArffCrashTender = () => {
    const g = new THREE.Group();
    // Heavy 6x6 airport fire crash tender (Rosenbauer Panther silhouette)
    const body = new THREE.Mesh(new RoundedBoxGeometry(3.0, 2.55, 10.6, 2, 0.24), gseRed);
    body.position.set(0, 2.02, 0);
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.42, 9.8), gseLime);
    stripe.position.set(0, 1.65, 0.1);
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.1, 2.3), gseGlass);
    cabGlass.position.set(0, 2.55, -3.75);
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38, metalness: 0.65 });
    for (const side of [-1.52, 1.52]) {
      for (const sz of [-0.6, 1.8, 3.8]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.5, 1.6), shutterMat);
        sh.position.set(side, 1.85, sz);
        g.add(sh);
      }
    }
    // Roof turret water cannon & emergency lightbar
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.45, 10), gseDark);
    turretBase.position.set(0, 3.45, -3.2);
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.6, 8), rimMat);
    cannon.rotation.x = Math.PI / 2 - 0.18;
    cannon.position.set(0, 3.72, -3.85);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.34), gseAmber.clone());
    bar.position.set(0, 3.42, -4.45);
    amberBeacons.push(bar.material);
    addGseWheels(g, [
      [-1.36, -3.3], [1.36, -3.3],
      [-1.36, 1.1], [1.36, 1.1],
      [-1.36, 3.1], [1.36, 3.1],
    ], true);
    g.add(body, stripe, cabGlass, turretBase, cannon, bar);
    return g;
  };

  const placeGse = (mesh, lx, lz, yaw, hw, hd) => {
    mesh.position.set(lx, GROUND_Y, lz);
    mesh.rotation.y = yaw;
    gseGroup.add(mesh);
    if (hw && hd) addLocalCollider(lx - hw, lx + hw, lz - hd, lz + hd, yaw);
  };

  // Pushback tugs near stands (kept off serviceRoadZ=-364 & taxilane L=-220)
  for (const [lx, lz, yaw] of [
    [-215, -356, 0],
    [-55, -356, 0],
    [105, -356, 0],
    [-590, -357, 0],
    [-434, -342, Math.PI * 0.2], // open stand T1-4
    [290, -338, 0.1],
    [1050, -342, 0],
  ]) {
    placeGse(createPushbackTug(lx === 1050 ? gseWhite : gseYellow), lx, lz, yaw, 1.3, 2.5);
  }

  // Baggage cart trains beside parked aircraft
  for (const [lx, lz, yaw] of [
    [-112, -322, Math.PI * 0.06],
    [48, -322, -Math.PI * 0.04],
    [-520, -328, 0],
    [-364, -328, 0],
    [694, -320, 0.12],
  ]) {
    placeGse(createBaggageTrain(), lx, lz, yaw, 1.0, 6.2);
  }

  // Aviation fuel bowsers (Jet A-1)
  for (const [lx, lz, yaw] of [
    [-156, -304, Math.PI * 0.5],
    [206, -304, -Math.PI * 0.5],
    [-468, -320, Math.PI * 0.5],
    [350, -315, 0.4], // open remote stand R-2
    [760, -318, Math.PI * 0.5], // open cargo stand R-5
  ]) {
    placeGse(createFuelBowser(), lx, lz, yaw, 1.4, 4.8);
  }

  // Mobile passenger boarding stairs at remote stands & hangar pad
  for (const [lx, lz, yaw] of [
    [284, -325, Math.PI * 0.45],
    [404, -325, Math.PI * 0.45],
    [844, -325, Math.PI * 0.45],
    [1044, -328, Math.PI * 0.48],
  ]) {
    placeGse(createBoardingStairs(), lx, lz, yaw, 1.2, 3.2);
  }

  // Checkered Follow-Me van stationed cleanly on east apron edge near ATC tower
  placeGse(createFollowMeVan(), 468, -342, Math.PI * 0.5, 1.2, 2.5);

  // Two iconic ARFF red crash tenders parked right outside Fire Station bay doors
  const arffZ = FIRE_STATION.z1 + 10; // -195 (well clear of Taxiway A north edge -151.5)
  placeGse(createArffCrashTender(), FIRE_STATION.x0 + 26, arffZ, Math.PI, 1.7, 5.5);
  placeGse(createArffCrashTender(), FIRE_STATION.x0 + 54, arffZ, Math.PI, 1.7, 5.5);

  // -------------------------------------------------------------------------
  // 3. Live Animated Runway 09/27 Departures & Arrivals
  //    Non-overlapping 100 s choreography — zero allocations in update()!
  // -------------------------------------------------------------------------
  const CYCLE = 100.0;

  // Departure: Flagship wide-body (Runway 09 → 27 climbout)
  const dep = createAirliner('wide', 'flagship', { isFlying: true, castShadow: true });
  fleetGroup.add(dep.group);

  // Arrival: Gulf wide-body (Approach west → touchdown → rollout → rapid-exit A5)
  const arr = createAirliner('wide', 'gulf', { isFlying: true, castShadow: true });
  fleetGroup.add(arr.group);

  // Pre-allocated touchdown tire smoke puff pool (zero runtime allocation)
  const smokeTex = makeSmokeTexture();
  const smokeGeo = new THREE.SphereGeometry(2.4, 8, 6);
  const smokeCount = 12;
  const smokePuffs = [];
  for (let i = 0; i < smokeCount; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: smokeTex,
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const m = new THREE.Mesh(smokeGeo, mat);
    m.visible = false;
    fleetGroup.add(m);
    smokePuffs.push({ mesh: m, mat, side: i % 2 === 0 ? -1 : 1, lag: Math.floor(i / 2) * 0.22 });
  }

  const updateBeaconStrobe = (ac, phase, gearDown, landingOn) => {
    const bCycle = phase % 1.25;
    const beaconOn = bCycle < 0.14;
    ac.beaconMat.opacity = beaconOn ? 0.98 : 0.14;

    if (ac.strobeMat) {
      const sCycle = phase % 1.5;
      const strobeOn = sCycle < 0.06 || (sCycle > 0.16 && sCycle < 0.22);
      ac.strobeMat.opacity = strobeOn ? 1.0 : 0.0;
    }
    if (ac.landingMat) ac.landingMat.opacity = landingOn ? 0.96 : 0.08;
    if (ac.landingBeam) ac.landingBeam.visible = landingOn;
    ac.gearGroup.visible = gearDown;
  };

  // Smooth easing helpers
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smoothstep = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  const updateDeparture = (t) => {
    // Start mid-takeoff roll so live action is immediately visible on load
    const u = (t + 16.0) % CYCLE;
    const s = dep.spec;
    const yBase = GROUND_Y + s.gearHeight;

    if (u >= 58.0) {
      dep.group.visible = false;
      return;
    }
    dep.group.visible = true;

    let x = -1600;
    let y = yBase;
    let pitch = 0;
    let gearDown = true;
    let landingOn = true;

    if (u < 6.0) {
      // Line-up & short hold on Runway 09 threshold
      x = -1600 + u * 2.0;
      y = yBase;
      pitch = 0;
    } else if (u < 30.0) {
      // Takeoff acceleration roll (x: -1588 → +180 over 24 s, C1-smooth into climb)
      const norm = (u - 6.0) / 24.0;
      x = -1588 + 1768 * (norm * norm * 0.90 + norm * 0.10);
      y = yBase;
      pitch = smoothstep(26.2, 30.0, u) * (12.5 * DEG);
    } else {
      // Airborne climbout eastward past Runway 27 end
      const ct = u - 30.0; // 0..28 s
      x = 180 + ct * 112 + ct * ct * 0.9;
      y = yBase + Math.pow(ct, 1.38) * 3.85;
      pitch = (12.5 + smoothstep(0, 4, ct) * 2.0) * DEG;
      if (u > 38.0) gearDown = false;
      if (u > 46.0) landingOn = false;
    }

    dep.group.position.set(x, y, RUNWAY.z);
    dep.group.rotation.set(pitch, -Math.PI / 2, 0); // -PI/2 = nose east (+X), +pitch = nose UP
    updateBeaconStrobe(dep, t + 0.3, gearDown, landingOn);
  };

  // Rollout helper (shared by arrival plane & tire smoke puffs for exact alignment)
  const rolloutX = (rt) => {
    // 30 s deceleration from v0 = 86 m/s → v1 = 26 m/s: x(-1260 → +420) = 1680 m
    const v0 = 86.0;
    const a = (86.0 - 26.0) / 30.0;
    return -1260 + v0 * rt - 0.5 * a * rt * rt;
  };

  const updateArrival = (t) => {
    // Enters final approach at t = 24 s (when dep is climbing east past x > 1200, y > 130 m)
    const u = (t + 76.0) % CYCLE;
    const s = arr.spec;
    const yBase = GROUND_Y + s.gearHeight;

    if (u >= 60.0) {
      arr.group.visible = false;
      for (const p of smokePuffs) p.mesh.visible = false;
      return;
    }
    arr.group.visible = true;

    let x = -3152;
    let z = RUNWAY.z;
    let y = yBase;
    let yaw = -Math.PI / 2;
    let pitch = 0;
    let landingOn = true;

    if (u < 22.0) {
      // Final approach glideslope west → east at 86 m/s down to touchdown at x = -1260
      const p = u / 22.0;
      x = -3152 + p * 1892;
      const flare = smoothstep(19.2, 22.0, u);
      const slopeY = 104.0 * (1 - p);
      y = yBase + slopeY * (1 - flare * 0.42);
      pitch = (2.8 + flare * 3.4) * DEG;
    } else if (u < 52.0) {
      // Velocity-continuous deceleration rollout to rapid-exit A5 at (420, 0)
      const rt = u - 22.0; // 0..30 s
      x = rolloutX(rt);
      y = yBase;
      pitch = (1 - smoothstep(0, 3.2, rt)) * (6.2 * DEG);
      landingOn = u < 48.0;
    } else {
      // Vacate cleanly north onto rapid-exit taxiway A5: [420, 0] → [540, -140]
      const vt = (u - 52.0) / 8.0;
      x = 420 + 120 * vt;
      z = -140 * smoothstep(0.0, 1.0, vt);
      y = yBase;
      const turn = smoothstep(0.0, 0.35, vt) * (1 - smoothstep(0.75, 1.0, vt));
      yaw = -Math.PI / 2 + turn * (46 * DEG);
      landingOn = false;
    }

    arr.group.position.set(x, y, z);
    arr.group.rotation.set(pitch, yaw, 0);
    updateBeaconStrobe(arr, t + 0.9, true, landingOn);

    // Touchdown white tire-smoke puff burst (anchored at exact main gear contact point)
    const tdAge = u - 22.0;
    for (const p of smokePuffs) {
      const age = tdAge - p.lag;
      if (age <= 0 || age >= 2.8) {
        p.mesh.visible = false;
        continue;
      }
      const k = age / 2.8;
      p.mesh.visible = true;
      p.mesh.position.set(
        rolloutX(Math.min(p.lag, 1.5)) - age * 12,
        GROUND_Y + 0.9 + k * 5.2,
        RUNWAY.z + p.side * (s.mainGearX + k * 2.8),
      );
      const sc = 0.7 + k * 2.6;
      p.mesh.scale.set(sc, sc * 0.65, sc);
      p.mat.opacity = (1 - k) * (1 - k) * 0.58;
    }
  };

  // Initial pose so first rendered frame looks alive immediately
  updateDeparture(0);
  updateArrival(0);

  // -------------------------------------------------------------------------
  // Per-frame update (zero object allocations)
  // -------------------------------------------------------------------------
  const update = (t = 0, _dt = 0.016, lightState = null) => {
    const time = Number.isFinite(t) ? t : 0;

    // Pulse static parked aircraft anti-collision beacons gently (staggered feel)
    const staticPulse = (time % 1.8) < 0.14;
    for (let i = 0; i < staticBeacons.length; i++) {
      staticBeacons[i].material.opacity = staticPulse ? 0.9 : 0.16;
    }

    // Pulse GSE amber roof beacons
    const gseFlash = (time % 0.9) < 0.45 ? 0xf59e0b : 0x6b4300;
    for (let i = 0; i < amberBeacons.length; i++) {
      amberBeacons[i].color.setHex(gseFlash);
    }

    // Dim beam slightly during bright noon, boost at dusk/night/monsoon
    const night = lightState && typeof lightState === 'object'
      ? Math.max(lightState.night ?? 0, lightState.monsoon ?? 0)
      : 0.25;
    if (dep.landingBeam?.material) dep.landingBeam.material.opacity = 0.07 + night * 0.19;
    if (arr.landingBeam?.material) arr.landingBeam.material.opacity = 0.07 + night * 0.19;

    updateDeparture(time);
    updateArrival(time);
  };

  return { update };
}
