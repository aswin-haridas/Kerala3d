/**
 * Shared procedural PBR/canvas materials, bilingual sign generator, and
 * light registry for Jawaharlal Nehru International Stadium, Kaloor, Kochi.
 *
 * Zero external texture assets required — DOM-safe for headless Node tests.
 */
import * as THREE from 'three';

function makeCanvas(width, height) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(width, height, draw, { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 8 } = {}) {
  const canvas = makeCanvas(width, height);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height, rng(width * 37 + height * 13));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

const layered = (step) => ({
  polygonOffset: true,
  polygonOffsetFactor: -step,
  polygonOffsetUnits: -step * 4,
});

function buildPitchGrassTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    // 10 mowed turf bands across the pitch length
    const bands = 10;
    const bh = h / bands;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2f7f34' : '#3a913e';
      ctx.fillRect(0, i * bh, w, bh + 1);
    }
    // Fine grass blade texture
    for (let i = 0; i < 18000; i++) {
      const g = 105 + Math.round(rand() * 62);
      ctx.fillStyle = `rgba(${Math.round(g * 0.42)},${g},${Math.round(g * 0.34)},0.22)`;
      ctx.fillRect(rand() * w, rand() * h, 1.5, 3);
    }
  });
}

function buildConcreteTex(base = 176) {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = `rgb(${base},${base - 2},${base - 6})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 10000; i++) {
      const v = base + Math.round((rand() - 0.5) * 32);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.28)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    // Architectural formwork panel seams
    ctx.strokeStyle = 'rgba(54,52,48,0.28)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Subtle monsoon rain streaks
    for (let i = 0; i < 18; i++) {
      const sx = rand() * w;
      const g = ctx.createLinearGradient(sx, 0, sx, h);
      g.addColorStop(0, 'rgba(60,58,52,0.14)');
      g.addColorStop(1, 'rgba(60,58,52,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 12 + rand() * 20, h);
    }
  });
}

function buildTensileRoofTex() {
  return canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f2f5f8';
    ctx.fillRect(0, 0, w, h);
    // Subtle radial seam lines for PTFE architectural membrane panels
    const cols = 8;
    const cw = w / cols;
    for (let i = 0; i < cols; i++) {
      const g = ctx.createLinearGradient(i * cw, 0, (i + 1) * cw, 0);
      g.addColorStop(0, '#dde4ec');
      g.addColorStop(0.5, '#f9fbfd');
      g.addColorStop(1, '#d9e0e8');
      ctx.fillStyle = g;
      ctx.fillRect(i * cw, 0, cw, h);
      ctx.fillStyle = 'rgba(90,104,120,0.22)';
      ctx.fillRect(i * cw, 0, 2, h);
    }
    for (let y = 0; y <= h; y += 128) {
      ctx.fillStyle = 'rgba(110,124,140,0.18)';
      ctx.fillRect(0, y, w, 2);
    }
  });
}

function buildSeatTierTex(primaryHex, accentHex) {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#4f555e'; // concrete riser
    ctx.fillRect(0, 0, w, h);
    const rows = 8;
    const cols = 16;
    const rh = h / rows;
    const cw = w / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = rand() < 0.84 ? primaryHex : accentHex;
        ctx.fillRect(c * cw + 1.5, r * rh + 3, cw - 3, rh - 8);
        // Seat shadow strip
        ctx.fillStyle = 'rgba(10,16,24,0.34)';
        ctx.fillRect(c * cw + 1.5, r * rh + rh - 5, cw - 3, 4);
      }
    }
  }, { repeatX: 14, repeatY: 1 });
}

function buildAsphaltTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#3d4044';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      const v = 56 + Math.round((rand() - 0.5) * 28);
      ctx.fillStyle = `rgba(${v},${v + 1},${v + 2},0.5)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    for (let i = 0; i < 36; i++) {
      const r = 18 + rand() * 48;
      const cx = rand() * w;
      const cy = rand() * h;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      const tone = rand() < 0.5 ? 48 : 74;
      g.addColorStop(0, `rgba(${tone},${tone},${tone + 2},0.12)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  });
}

function buildPaverTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#6c6862';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) {
      for (let c = -1; c < 8; c++) {
        const warm = rand() < 0.22;
        const v = 148 + Math.round((rand() - 0.5) * 32);
        ctx.fillStyle = warm ? `rgb(${v + 14},${v - 2},${v - 18})` : `rgb(${v},${v - 4},${v - 10})`;
        ctx.fillRect(c * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14);
      }
    }
  }, { repeatX: 10, repeatY: 10 });
}

function buildGraniteTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#6a6f75';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) {
      const off = (r % 2) * 32;
      for (let c = -1; c <= 4; c++) {
        const v = 102 + Math.round((rand() - 0.5) * 26);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
        ctx.fillRect(c * 64 + off + 1, r * 32 + 1, 62, 30);
      }
    }
    for (let i = 0; i < 4000; i++) {
      const v = rand() < 0.5 ? 60 : 185;
      ctx.fillStyle = `rgba(${v},${v},${v},0.2)`;
      ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
    }
  });
}

function buildLateriteTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#5a4337';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) {
      const off = (r % 2) * 32;
      for (let c = -1; c <= 4; c++) {
        const red = 132 + Math.round((rand() - 0.5) * 30);
        ctx.fillStyle = `rgb(${red},${62 + Math.round((rand() - 0.5) * 16)},${40 + Math.round((rand() - 0.5) * 12)})`;
        ctx.fillRect(c * 64 + off + 2, r * 32 + 2, 60, 28);
      }
    }
  });
}

function buildGlassSkyboxTex() {
  return canvasTex(512, 256, (ctx, w, h, rand) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#163854');
    g.addColorStop(0.55, '#255a7e');
    g.addColorStop(1, '#102436');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const cols = 8;
    const cw = w / cols;
    for (let c = 0; c < cols; c++) {
      if (rand() < 0.55) {
        ctx.fillStyle = `rgba(255,220,145,${0.08 + rand() * 0.14})`;
        ctx.fillRect(c * cw + 4, 24, cw - 8, h - 48);
      }
      ctx.fillStyle = '#202b36';
      ctx.fillRect(c * cw - 2, 0, 4, h);
    }
    ctx.fillStyle = '#202b36';
    ctx.fillRect(0, h - 18, w, 18);
    ctx.fillRect(0, 0, w, 14);
  }, { repeatX: 16, repeatY: 1 });
}

let cachedMaterials = null;

/**
 * Return cached shared PBR materials for all JLN Stadium modules.
 */
export function createStadiumMaterials() {
  if (cachedMaterials) return cachedMaterials;

  const pitchTex = buildPitchGrassTex();
  const concreteTex = buildConcreteTex(178);
  const darkConcreteTex = buildConcreteTex(124);
  const roofTex = buildTensileRoofTex();
  const yellowSeatsTex = buildSeatTierTex('#facc15', '#1d4ed8');
  const blueSeatsTex = buildSeatTierTex('#1d4ed8', '#facc15');
  const asphaltTex = buildAsphaltTex();
  const paverTex = buildPaverTex();
  const graniteTex = buildGraniteTex();
  const lateriteTex = buildLateriteTex();
  const skyboxTex = buildGlassSkyboxTex();

  cachedMaterials = {
    pitchGrass: new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.92,
      metalness: 0.0,
      ...layered(2),
    }),
    runoffTurf: new THREE.MeshStandardMaterial({
      color: 0x26632a,
      roughness: 0.95,
      metalness: 0.0,
      ...layered(1),
    }),
    trackApron: new THREE.MeshStandardMaterial({
      color: 0x8f4338,
      roughness: 0.9,
      metalness: 0.02,
      ...layered(1),
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.88,
      metalness: 0.04,
    }),
    darkConcrete: new THREE.MeshStandardMaterial({
      map: darkConcreteTex,
      roughness: 0.9,
      metalness: 0.04,
    }),
    roofMembrane: new THREE.MeshStandardMaterial({
      map: roofTex,
      roughness: 0.52,
      metalness: 0.08,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    }),
    yellowSeats: new THREE.MeshStandardMaterial({
      map: yellowSeatsTex,
      roughness: 0.72,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    blueSeats: new THREE.MeshStandardMaterial({
      map: blueSeatsTex,
      roughness: 0.72,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    blastersYellow: new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.48,
      metalness: 0.12,
    }),
    blastersBlue: new THREE.MeshStandardMaterial({
      color: 0x0b3c8a,
      roughness: 0.46,
      metalness: 0.16,
    }),
    skyboxGlass: new THREE.MeshStandardMaterial({
      map: skyboxTex,
      roughness: 0.1,
      metalness: 0.55,
      envMapIntensity: 1.9,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x76808a,
      roughness: 0.36,
      metalness: 0.78,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x262e36,
      roughness: 0.44,
      metalness: 0.72,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.92,
      metalness: 0.02,
      ...layered(1),
    }),
    paverPlaza: new THREE.MeshStandardMaterial({
      map: paverTex,
      roughness: 0.9,
      metalness: 0.02,
      ...layered(2),
    }),
    granite: new THREE.MeshStandardMaterial({
      map: graniteTex,
      roughness: 0.78,
      metalness: 0.06,
    }),
    laterite: new THREE.MeshStandardMaterial({
      map: lateriteTex,
      roughness: 0.94,
    }),
    markingWhite: new THREE.MeshStandardMaterial({
      color: 0xf4f4f0,
      roughness: 0.7,
      ...layered(4),
    }),
    markingYellow: new THREE.MeshStandardMaterial({
      color: 0xf5c518,
      roughness: 0.72,
      ...layered(4),
    }),
    curbYellow: new THREE.MeshStandardMaterial({
      color: 0xe2ae1d,
      roughness: 0.78,
    }),
    curbWhite: new THREE.MeshStandardMaterial({
      color: 0xe8e6df,
      roughness: 0.8,
    }),
  };

  return cachedMaterials;
}

/**
 * Generate crisp high-DPI canvas texture for Malayalam + English bilingual stadium signage.
 */
export function makeSignTexture({
  lines = [],
  bg = '#0b3c8a',
  fg = '#ffffff',
  accent = '#facc15',
  border = null,
  width = 1024,
  height = 256,
  subAlign = 'center',
} = {}) {
  const canvas = makeCanvas(width, height);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([11, 60, 138, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (accent) {
    const bar = Math.max(8, Math.round(height * 0.06));
    ctx.fillStyle = accent;
    ctx.fillRect(0, height - bar, width, bar);
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(6, Math.round(Math.min(width, height) * 0.04));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth);
  }

  const normalized = lines.map((line) => (typeof line === 'string' ? { text: line } : line));
  const count = Math.max(1, normalized.length);
  const usableH = height - (accent ? Math.round(height * 0.08) : 0) - 16;
  const bandH = usableH / count;

  ctx.textBaseline = 'middle';
  normalized.forEach((item, idx) => {
    const text = item.text ?? '';
    const isMl = /[\u0d00-\u0d7f]/.test(text);
    const fontSize = item.size ?? Math.round(bandH * (isMl ? 0.56 : 0.62));
    const weight = item.weight ?? (idx === 0 ? '700' : '600');
    const family = isMl
      ? '"Noto Sans Malayalam", "Manjari", "Meera", system-ui, sans-serif'
      : '"Inter", "Helvetica Neue", system-ui, sans-serif';
    ctx.font = `${weight} ${fontSize}px ${family}`;
    ctx.fillStyle = item.color ?? fg;
    ctx.textAlign = item.align ?? subAlign;
    const x = ctx.textAlign === 'left' ? 36 : ctx.textAlign === 'right' ? width - 36 : width / 2;
    const y = 8 + bandH * (idx + 0.5);
    ctx.fillText(text, x, y, width - 56);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Lightweight registry for stadium floodlights, scoreboards, LED boards, beacons & plaza lamps.
 */
export function createLightRegistry() {
  const entries = [];
  let lastNight = -1;
  let lastBoost = -1;
  let lastCount = -1;
  return {
    entries,
    add(target, baseIntensity = 1, group = 'default') {
      const entry = { target, baseIntensity, group };
      entries.push(entry);
      return entry;
    },
    setGroup(group, factor) {
      lastCount = -1;
      for (const e of entries) {
        if (e.group === group) applyEntry(e, factor);
      }
    },
    setAll(factor) {
      lastCount = -1;
      for (const e of entries) applyEntry(e, factor);
    },
    setNight(nightAmount, visibilityBoost = 0) {
      const n = Math.max(0, Math.min(1, nightAmount));
      const boost = Math.max(0, Math.min(1, visibilityBoost));
      if (entries.length === lastCount && Math.abs(n - lastNight) < 0.002 && Math.abs(boost - lastBoost) < 0.002) return;
      lastNight = n;
      lastBoost = boost;
      lastCount = entries.length;
      const flood = Math.min(1, Math.max(n, boost * 0.85));
      const plaza = Math.min(1, Math.max(n * 0.95, boost * 0.45));
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const factor = e.group === 'beacon'
          ? 0.45 + flood * 0.55
          : (e.group === 'floodlight' || e.group === 'scoreboard' || e.group === 'adboard')
            ? Math.max(0.25, flood)
            : plaza;
        applyEntry(e, factor);
      }
    },
    update(sunElevationRad, monsoonAmount = 0) {
      const t = Math.max(0, Math.min(1, (0.14 - sunElevationRad) / 0.24));
      const smooth = t * t * (3 - 2 * t);
      this.setNight(smooth, monsoonAmount * 0.75);
    },
    clear() {
      entries.length = 0;
      lastCount = -1;
    },
  };
}

function applyEntry({ target, baseIntensity }, factor) {
  const value = baseIntensity * factor;
  if (typeof target === 'function') {
    target(value, factor);
  } else if (target && typeof target === 'object') {
    if ('intensity' in target && typeof target.intensity === 'number') {
      target.intensity = value;
    } else if ('emissiveIntensity' in target && typeof target.emissiveIntensity === 'number') {
      target.emissiveIntensity = value;
    } else if ('opacity' in target && typeof target.opacity === 'number') {
      target.opacity = value;
    }
  }
}
