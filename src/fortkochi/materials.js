/**
 * Shared procedural PBR/canvas materials, bilingual heritage sign generator, and
 * light registry for Fort Kochi FULL & Mattancherry.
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
  draw(ctx, width, height, rng(width * 29 + height * 19));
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

function buildPlasterTex(hexBase, streakAlpha = 0.14) {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = hexBase;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4800; i++) {
      const bright = rand() < 0.5;
      ctx.fillStyle = bright ? 'rgba(255,250,240,0.08)' : 'rgba(54,44,34,0.08)';
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    // Tropical monsoon weathering streaks
    for (let i = 0; i < 16; i++) {
      const sx = rand() * w;
      const g = ctx.createLinearGradient(sx, 0, sx, h);
      g.addColorStop(0, `rgba(60,52,40,${streakAlpha})`);
      g.addColorStop(0.5, 'rgba(60,52,40,0)');
      g.addColorStop(1, `rgba(48,46,36,${streakAlpha * 1.15})`);
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 10 + rand() * 18, h);
    }
  });
}

function buildLateriteTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#4f3a2e';
    ctx.fillRect(0, 0, w, h);
    const bh = 32;
    const bw = 64;
    for (let r = 0; r < h / bh; r++) {
      const off = (r % 2) * (bw / 2);
      for (let c = -1; c <= w / bw; c++) {
        const red = 128 + Math.round((rand() - 0.5) * 34);
        const green = 58 + Math.round((rand() - 0.5) * 20);
        const blue = 36 + Math.round((rand() - 0.5) * 14);
        ctx.fillStyle = `rgb(${red},${green},${blue})`;
        ctx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    // Coastal moss & pores
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = rand() < 0.16 ? 'rgba(62,84,42,0.28)' : 'rgba(34,16,10,0.34)';
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
  });
}

function buildTerracottaTileTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#752f19';
    ctx.fillRect(0, 0, w, h);
    const tw = 32;
    const th = 32;
    for (let y = 0; y < h; y += th) {
      const shift = ((y / th) % 2) * 16;
      for (let x = -tw; x < w + tw; x += tw) {
        const r = 152 + Math.round((rand() - 0.5) * 44);
        const g = 64 + Math.round((rand() - 0.5) * 26);
        const b = 34 + Math.round((rand() - 0.5) * 16);
        const grad = ctx.createLinearGradient(x + shift, y, x + shift + tw, y);
        grad.addColorStop(0, `rgb(${Math.max(0, r - 38)},${Math.max(0, g - 22)},${Math.max(0, b - 12)})`);
        grad.addColorStop(0.5, `rgb(${r},${g},${b})`);
        grad.addColorStop(1, `rgb(${Math.max(0, r - 44)},${Math.max(0, g - 24)},${Math.max(0, b - 14)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + shift, y, tw, th - 2);
        ctx.fillStyle = 'rgba(28,12,6,0.46)';
        ctx.fillRect(0, y + th - 3, w, 3);
      }
    }
    // Slight weathered lichen/soot patina
    for (let i = 0; i < 18; i++) {
      const sx = rand() * w;
      const g = ctx.createLinearGradient(sx, 0, sx, h);
      g.addColorStop(0, 'rgba(38,44,24,0.18)');
      g.addColorStop(1, 'rgba(38,44,24,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 12 + rand() * 20, h);
    }
  });
}

function buildTeakTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#5c3a21';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      const v = Math.round((rand() - 0.5) * 22);
      ctx.fillStyle = `rgb(${92 + v},${58 + Math.round(v * 0.7)},${33 + Math.round(v * 0.5)})`;
      ctx.fillRect(0, y, w, 3);
    }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = 'rgba(32,16,8,0.22)';
      ctx.fillRect(0, Math.floor(rand() * h), w, 2);
    }
  });
}

function buildCobbleTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#5a5752';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) {
      const off = (r % 2) * 16;
      for (let c = -1; c <= 8; c++) {
        const v = 122 + Math.round((rand() - 0.5) * 34);
        ctx.fillStyle = `rgb(${v},${v - 3},${v - 7})`;
        ctx.fillRect(c * 32 + off + 2, r * 16 + 2, 28, 12);
      }
    }
  }, { repeatX: 8, repeatY: 8 });
}

function buildSandTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#d7be8e';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 18000; i++) {
      const d = Math.round((rand() - 0.5) * 34);
      ctx.fillStyle = `rgba(${215 + d},${190 + d},${142 + Math.round(d * 0.8)},0.45)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    // Wind-rippled sand bands
    for (let y = 0; y < h; y += 16) {
      ctx.fillStyle = 'rgba(148,118,74,0.08)';
      ctx.fillRect(0, y, w, 5);
    }
  }, { repeatX: 10, repeatY: 16 });
}

function buildWaterTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#185b74';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 65; i++) {
      const cx = rand() * w;
      const cy = rand() * h;
      const rx = 24 + rand() * 58;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      g.addColorStop(0, rand() < 0.5 ? 'rgba(42,126,150,0.22)' : 'rgba(12,56,74,0.22)');
      g.addColorStop(1, 'rgba(24,91,116,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
    }
    // Crisp specular ripple streaks
    ctx.fillStyle = 'rgba(210,238,246,0.16)';
    for (let i = 0; i < 120; i++) {
      ctx.fillRect(rand() * w, rand() * h, 14 + rand() * 34, 2);
    }
  }, { repeatX: 18, repeatY: 12 });
}

function buildNetRopeTex() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(62,48,34,0.82)';
    ctx.lineWidth = 2.5;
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
  });
}

function buildAzulejoTex() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(0, 0, w, h);
    const s = 64;
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        ctx.strokeStyle = '#1e4b8a';
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 4, y + 4, s - 8, s - 8);
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.moveTo(x + s / 2, y + 12);
        ctx.lineTo(x + s - 12, y + s / 2);
        ctx.lineTo(x + s / 2, y + s - 12);
        ctx.lineTo(x + 12, y + s / 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f4f2ec';
        ctx.beginPath();
        ctx.arc(x + s / 2, y + s / 2, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, { repeatX: 4, repeatY: 2 });
}

function buildGrassTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#3f692f';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8000; i++) {
      const g = 88 + Math.round(rand() * 54);
      ctx.fillStyle = `rgba(${Math.round(g * 0.56)},${g},${Math.round(g * 0.36)},0.34)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 3);
    }
  }, { repeatX: 10, repeatY: 10 });
}

let cachedMaterials = null;

export function createFortKochiMaterials() {
  if (cachedMaterials) return cachedMaterials;

  const lateriteTex = buildLateriteTex();
  const tileTex = buildTerracottaTileTex();
  const teakTex = buildTeakTex();
  const cobbleTex = buildCobbleTex();
  const sandTex = buildSandTex();
  const waterTex = buildWaterTex();
  const netTex = buildNetRopeTex();
  const azulejoTex = buildAzulejoTex();
  const grassTex = buildGrassTex();

  cachedMaterials = {
    laterite: new THREE.MeshStandardMaterial({ map: lateriteTex, roughness: 0.94 }),
    terracottaRoof: new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.84, side: THREE.DoubleSide }),
    teak: new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.78 }),
    graniteSeawall: new THREE.MeshStandardMaterial({ map: cobbleTex, color: 0x8e8c86, roughness: 0.86 }),
    cobble: new THREE.MeshStandardMaterial({ map: cobbleTex, roughness: 0.88, ...layered(2) }),
    sand: new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.96, ...layered(1) }),
    water: new THREE.MeshStandardMaterial({
      map: waterTex,
      color: 0x20708a,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.8,
    }),
    fishingNet: new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.2,
      roughness: 0.92,
      side: THREE.DoubleSide,
    }),
    churchWhitewash: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#f5f1e6', 0.12), roughness: 0.86 }),
    ochre: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#d9a03b', 0.14), roughness: 0.86 }),
    cream: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#efe4cc', 0.12), roughness: 0.86 }),
    terracottaWall: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#c46542', 0.14), roughness: 0.88 }),
    sage: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#8ea38b', 0.14), roughness: 0.86 }),
    indigo: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#3a5482', 0.14), roughness: 0.86 }),
    mustard: new THREE.MeshStandardMaterial({ map: buildPlasterTex('#cca132', 0.14), roughness: 0.86 }),
    shutterGreen: new THREE.MeshStandardMaterial({ color: 0x2d5a42, roughness: 0.68 }),
    azulejo: new THREE.MeshStandardMaterial({ map: azulejoTex, roughness: 0.35, metalness: 0.08 }),
    grass: new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, ...layered(1) }),
    iron: new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.52, metalness: 0.72 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x264858,
      roughness: 0.1,
      metalness: 0.5,
      envMapIntensity: 1.8,
    }),
    ferryTeal: new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.48, metalness: 0.2 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc99c3b, roughness: 0.3, metalness: 0.82 }),
  };

  return cachedMaterials;
}

export function makeSignTexture({
  lines = [],
  bg = '#f4ead2',
  fg = '#2c221a',
  accent = '#8c3b20',
  border = '#5a3a22',
  width = 1024,
  height = 256,
  subAlign = 'center',
} = {}) {
  const canvas = makeCanvas(width, height);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([244, 234, 210, 255]), 1, 1);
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
      : '"Georgia", "Inter", serif';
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
        if (e.group !== group) continue;
        applyEntry(e, factor);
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
      const dusk = Math.min(1, Math.max(n, boost * 0.65));
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const factor = e.group === 'beacon'
          ? 0.4 + dusk * 0.6
          : e.group === 'warm' || e.group === 'street' || e.group === 'cafe'
            ? dusk
            : 0.25 + dusk * 0.75;
        applyEntry(e, factor);
      }
    },
    update(sunElevationRad, monsoonAmount = 0) {
      const t = Math.max(0, Math.min(1, (0.16 - sunElevationRad) / 0.26));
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
