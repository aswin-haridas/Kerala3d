/**
 * Shared procedural PBR/canvas materials, bilingual sign generator, and
 * light registry for Cochin International Airport (CIAL / COK).
 *
 * Zero external texture assets required — all textures are generated on
 * offscreen HTML5 canvases and cached per session.
 */
import * as THREE from 'three';

function makeCanvas(width, height) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Deterministic PRNG (mulberry32) so procedural textures are reproducible. */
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
  draw(ctx, width, height, rng(width * 31 + height * 17));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function makeNormalFromCanvas(srcCanvas, strength = 2.4, repeatX = 1, repeatY = 1) {
  if (!srcCanvas || typeof document === 'undefined') return null;
  const { width, height } = srcCanvas;
  const data = srcCanvas.getContext('2d').getImageData(0, 0, width, height).data;
  const outCanvas = makeCanvas(width, height);
  const ctx = outCanvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const lum = (x, y) => {
    const i = (((y + height) % height) * width + ((x + width) % width)) * 4;
    return (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * width + x) * 4;
      img.data[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      img.data[o + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      img.data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const layered = (step) => ({
  polygonOffset: true,
  polygonOffsetFactor: -step,
  polygonOffsetUnits: -step * 4,
});

function buildAsphaltTex(dark = false) {
  const base = dark ? 44 : 62;
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = `rgb(${base},${base + 1},${base + 3})`;
    ctx.fillRect(0, 0, w, h);
    // Coarse aggregate speckle
    for (let i = 0; i < 16000; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const v = base + Math.round((rand() - 0.5) * 32);
      ctx.fillStyle = `rgba(${v},${v},${v + 1},0.55)`;
      ctx.fillRect(x, y, rand() < 0.7 ? 2 : 3, 2);
    }
    // Subtle weathering patches
    for (let i = 0; i < 45; i++) {
      const r = 18 + rand() * 54;
      const g = ctx.createRadialGradient(rand() * w, rand() * h, 0, rand() * w, rand() * h, r);
      const tone = rand() < 0.5 ? base - 10 : base + 12;
      g.addColorStop(0, `rgba(${tone},${tone},${tone + 2},0.12)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    // Micro-grooves on dark runway asphalt
    if (dark) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);
    }
  });
}

function buildConcreteApronTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#a8a49a';
    ctx.fillRect(0, 0, w, h);
    const cols = 4;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tone = 158 + Math.round((rand() - 0.5) * 20);
        ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 10})`;
        ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
      }
    }
    // Aggregate grain
    for (let i = 0; i < 9000; i++) {
      const v = 130 + Math.round(rand() * 55);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.18)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    // Oil & tire streaks
    for (let i = 0; i < 14; i++) {
      const cx = rand() * w;
      const cy = rand() * h;
      const rx = 14 + rand() * 34;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      g.addColorStop(0, 'rgba(42,38,34,0.22)');
      g.addColorStop(1, 'rgba(42,38,34,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tar-sealed expansion joints
    ctx.strokeStyle = 'rgba(48,46,42,0.72)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= cols; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cw, 0);
      ctx.lineTo(i * cw, h);
      ctx.stroke();
    }
    for (let j = 0; j <= rows; j++) {
      ctx.beginPath();
      ctx.moveTo(0, j * ch);
      ctx.lineTo(w, j * ch);
      ctx.stroke();
    }
  });
}

function buildTerracottaRoofTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#7e341c';
    ctx.fillRect(0, 0, w, h);
    const tileW = 32;
    const tileH = 32;
    for (let y = 0; y < h; y += tileH) {
      for (let x = 0; x < w; x += tileW) {
        const shift = ((y / tileH) % 2) * (tileW / 2);
        const r = 152 + Math.round((rand() - 0.5) * 44);
        const g = 66 + Math.round((rand() - 0.5) * 26);
        const b = 36 + Math.round((rand() - 0.5) * 18);
        const grad = ctx.createLinearGradient(x + shift, y, x + shift + tileW, y);
        grad.addColorStop(0, `rgb(${Math.max(0, r - 34)},${Math.max(0, g - 20)},${Math.max(0, b - 12)})`);
        grad.addColorStop(0.45, `rgb(${r},${g},${b})`);
        grad.addColorStop(1, `rgb(${Math.max(0, r - 42)},${Math.max(0, g - 24)},${Math.max(0, b - 16)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + shift, y, tileW, tileH - 2);
        if (x + shift + tileW > w) ctx.fillRect(x + shift - w, y, tileW, tileH - 2);
        // Course overlap shadow
        ctx.fillStyle = 'rgba(32,12,6,0.45)';
        ctx.fillRect(0, y + tileH - 3, w, 3);
      }
    }
    // Slight Kerala monsoon darkening streaks
    for (let i = 0; i < 16; i++) {
      const sx = rand() * w;
      const g = ctx.createLinearGradient(sx, 0, sx, h);
      g.addColorStop(0, 'rgba(30,22,14,0.18)');
      g.addColorStop(1, 'rgba(30,22,14,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 10 + rand() * 18, h);
    }
  });
}

function buildLateriteTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#5a4337';
    ctx.fillRect(0, 0, w, h);
    const bh = 32;
    const bw = 64;
    for (let r = 0; r < h / bh; r++) {
      const off = (r % 2) * (bw / 2);
      for (let c = -1; c <= w / bw; c++) {
        const red = 132 + Math.round((rand() - 0.5) * 32);
        const green = 62 + Math.round((rand() - 0.5) * 18);
        const blue = 40 + Math.round((rand() - 0.5) * 14);
        ctx.fillStyle = `rgb(${red},${green},${blue})`;
        ctx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    // Pitted porous speckle
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = rand() < 0.7 ? 'rgba(42,18,12,0.35)' : 'rgba(180,105,72,0.22)';
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
  });
}

function buildGraniteTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#6f7377';
    ctx.fillRect(0, 0, w, h);
    const bh = 32;
    const bw = 64;
    for (let r = 0; r < h / bh; r++) {
      const off = (r % 2) * (bw / 2);
      for (let c = -1; c <= w / bw; c++) {
        const v = 104 + Math.round((rand() - 0.5) * 28);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
      }
    }
    for (let i = 0; i < 4500; i++) {
      const v = rand() < 0.5 ? 60 : 185;
      ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
      ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
    }
  });
}

function buildPlasterTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#e7dfd0';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const v = 212 + Math.round((rand() - 0.5) * 28);
      ctx.fillStyle = `rgba(${v},${v - 8},${v - 20},0.22)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    for (let i = 0; i < 12; i++) {
      const sx = rand() * w;
      const g = ctx.createLinearGradient(sx, 0, sx, h);
      g.addColorStop(0, 'rgba(92,84,70,0.08)');
      g.addColorStop(0.5, 'rgba(92,84,70,0.0)');
      g.addColorStop(1, 'rgba(68,66,54,0.12)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 12 + rand() * 22, h);
    }
  });
}

function buildGlassCurtainTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1e4b66');
    sky.addColorStop(0.42, '#2d708a');
    sky.addColorStop(0.65, '#478b9c');
    sky.addColorStop(1, '#1a3647');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Subtle interior warm/cool pane variation
    const cols = 8;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < 0.28) {
          ctx.fillStyle = `rgba(220,242,248,${0.05 + rand() * 0.1})`;
          ctx.fillRect(c * cw + 3, r * ch + 4, cw - 6, ch - 8);
        } else if (rand() < 0.18) {
          ctx.fillStyle = `rgba(255,220,160,${0.04 + rand() * 0.08})`;
          ctx.fillRect(c * cw + 3, r * ch + 4, cw - 6, ch - 8);
        }
      }
    }
    // Anodized aluminium mullions
    ctx.fillStyle = '#243038';
    for (let c = 0; c <= cols; c++) ctx.fillRect(c * cw - 2, 0, 4, h);
    for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * ch - 3, w, 6);
    // Thin specular highlight stripe along mullions
    ctx.fillStyle = 'rgba(180,210,224,0.28)';
    for (let c = 0; c < cols; c++) ctx.fillRect(c * cw + 2, 0, 1.5, h);
  });
}

function buildSolarPanelTex() {
  return canvasTex(512, 512, (ctx, w, h) => {
    // Silver aluminium outer frame
    ctx.fillStyle = '#9aa6b4';
    ctx.fillRect(0, 0, w, h);
    const cols = 6;
    const rows = 10;
    const pad = 10;
    const cw = (w - pad * 2) / cols;
    const ch = (h - pad * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = pad + c * cw + 2;
        const y = pad + r * ch + 2;
        const grad = ctx.createLinearGradient(x, y, x + cw, y + ch);
        grad.addColorStop(0, '#0a1c42');
        grad.addColorStop(0.5, '#12306a');
        grad.addColorStop(1, '#0b1e48');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cw - 4, ch - 4);
        // Silver busbars
        ctx.fillStyle = 'rgba(195,212,232,0.42)';
        ctx.fillRect(x + cw * 0.25, y, 1.5, ch - 4);
        ctx.fillRect(x + cw * 0.72, y, 1.5, ch - 4);
      }
    }
    // Cell border dividers
    ctx.strokeStyle = 'rgba(180,196,214,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
  });
}

function buildCorrugatedMetalTex() {
  return canvasTex(256, 256, (ctx, w, h) => {
    const ribs = 16;
    const rw = w / ribs;
    for (let i = 0; i < ribs; i++) {
      const g = ctx.createLinearGradient(i * rw, 0, (i + 1) * rw, 0);
      g.addColorStop(0, '#7c848c');
      g.addColorStop(0.4, '#c4ccd2');
      g.addColorStop(0.65, '#aeb6be');
      g.addColorStop(1, '#687078');
      ctx.fillStyle = g;
      ctx.fillRect(i * rw, 0, rw, h);
    }
    // Horizontal panel seam
    ctx.fillStyle = 'rgba(40,46,52,0.35)';
    ctx.fillRect(0, h / 2 - 1, w, 2);
  });
}

function buildAirsideGrassTex() {
  return canvasTex(512, 512, (ctx, w, h, rand) => {
    ctx.fillStyle = '#3f5f2b';
    ctx.fillRect(0, 0, w, h);
    // Subtle mowing bands
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92,130,52,0.18)' : 'rgba(30,52,20,0.16)';
      ctx.fillRect(0, (i * h) / 8, w, h / 8);
    }
    for (let i = 0; i < 14000; i++) {
      const g = 74 + Math.round(rand() * 58);
      ctx.fillStyle = `rgba(${Math.round(g * 0.62)},${g},${Math.round(g * 0.36)},0.42)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 3);
    }
  }, { repeatX: 18, repeatY: 6 });
}

function buildPlazaPaverTex() {
  return canvasTex(256, 256, (ctx, w, h, rand) => {
    ctx.fillStyle = '#756f66';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) {
      for (let c = -1; c < 8; c++) {
        const v = 148 + Math.round((rand() - 0.5) * 32);
        ctx.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
        ctx.fillRect(c * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14);
      }
    }
  }, { repeatX: 8, repeatY: 8 });
}

let cachedMaterials = null;

/**
 * Return cached shared PBR materials for all airport modules.
 */
export function createAirportMaterials() {
  if (cachedMaterials) return cachedMaterials;

  const asphaltTex = buildAsphaltTex(false);
  const runwayTex = buildAsphaltTex(true);
  const apronTex = buildConcreteApronTex();
  const roofTex = buildTerracottaRoofTex();
  const lateriteTex = buildLateriteTex();
  const graniteTex = buildGraniteTex();
  const plasterTex = buildPlasterTex();
  const glassTex = buildGlassCurtainTex();
  const solarTex = buildSolarPanelTex();
  const metalTex = buildCorrugatedMetalTex();
  const grassTex = buildAirsideGrassTex();
  const paverTex = buildPlazaPaverTex();

  const roofNormal = makeNormalFromCanvas(roofTex.image, 2.2);
  const lateriteNormal = makeNormalFromCanvas(lateriteTex.image, 2.6);
  const metalNormal = makeNormalFromCanvas(metalTex.image, 2.4);

  cachedMaterials = {
    asphalt: new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.92,
      metalness: 0.02,
      ...layered(1),
    }),
    runwayAsphalt: new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.9,
      metalness: 0.03,
      ...layered(2),
    }),
    concreteApron: new THREE.MeshStandardMaterial({
      map: apronTex,
      roughness: 0.88,
      metalness: 0.02,
      ...layered(2),
    }),
    terracottaRoof: new THREE.MeshStandardMaterial({
      map: roofTex,
      normalMap: roofNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.82,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    lateriteWall: new THREE.MeshStandardMaterial({
      map: lateriteTex,
      normalMap: lateriteNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.94,
    }),
    granitePlinth: new THREE.MeshStandardMaterial({
      map: graniteTex,
      roughness: 0.78,
      metalness: 0.06,
    }),
    plasterWall: new THREE.MeshStandardMaterial({
      map: plasterTex,
      roughness: 0.9,
    }),
    creamFacade: new THREE.MeshStandardMaterial({
      map: plasterTex,
      color: 0xf4ead6,
      roughness: 0.84,
    }),
    glassCurtain: new THREE.MeshStandardMaterial({
      map: glassTex,
      roughness: 0.08,
      metalness: 0.45,
      envMapIntensity: 1.9,
    }),
    darkGlass: new THREE.MeshStandardMaterial({
      color: 0x163848,
      roughness: 0.06,
      metalness: 0.65,
      envMapIntensity: 2.1,
    }),
    solarPanel: new THREE.MeshStandardMaterial({
      map: solarTex,
      roughness: 0.16,
      metalness: 0.62,
      envMapIntensity: 1.5,
    }),
    corrugatedMetal: new THREE.MeshStandardMaterial({
      map: metalTex,
      normalMap: metalNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.46,
      metalness: 0.58,
      side: THREE.DoubleSide,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x707880,
      roughness: 0.38,
      metalness: 0.75,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x2a3138,
      roughness: 0.42,
      metalness: 0.7,
    }),
    goldAccent: new THREE.MeshStandardMaterial({
      color: 0xc99c3b,
      roughness: 0.32,
      metalness: 0.78,
    }),
    cialBlue: new THREE.MeshStandardMaterial({
      color: 0x0d3666,
      roughness: 0.42,
      metalness: 0.15,
    }),
    grassAirside: new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.96,
      metalness: 0.0,
    }),
    paverPlaza: new THREE.MeshStandardMaterial({
      map: paverTex,
      roughness: 0.9,
      ...layered(2),
    }),
    markingWhite: new THREE.MeshStandardMaterial({
      color: 0xebeae4,
      roughness: 0.75,
      ...layered(4),
    }),
    markingYellow: new THREE.MeshStandardMaterial({
      color: 0xe6b422,
      roughness: 0.72,
      ...layered(4),
    }),
    markingRed: new THREE.MeshStandardMaterial({
      color: 0xc42828,
      roughness: 0.74,
      ...layered(4),
    }),
    curbYellow: new THREE.MeshStandardMaterial({
      color: 0xe0aa1e,
      roughness: 0.78,
    }),
    curbWhite: new THREE.MeshStandardMaterial({
      color: 0xe2e0d8,
      roughness: 0.8,
    }),
  };

  return cachedMaterials;
}

/**
 * Generate a crisp high-DPI canvas texture for Malayalam + English bilingual airport signs.
 * Works for taxiway yellow/black signs, deep navy CIAL fascia signs, and green highway gantries.
 */
export function makeSignTexture({
  lines = [],
  bg = '#0b2f5c',
  fg = '#ffffff',
  accent = '#eab308',
  border = null,
  width = 1024,
  height = 256,
  subAlign = 'center',
} = {}) {
  const canvas = makeCanvas(width, height);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([11, 47, 92, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(0, height - Math.max(8, Math.round(height * 0.06)), width, Math.max(8, Math.round(height * 0.06)));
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
 * Lightweight registry for airport lights, emissive fixtures, and glow callbacks.
 * Lets time-of-day / sunset / night / monsoon logic update every airport light
 * cleanly without traversing the entire Three.js scene graph per frame.
 */
export function createLightRegistry() {
  const entries = [];
  let lastNight = -1;
  let lastBoost = -1;
  let lastCount = -1;
  return {
    entries,
    /**
     * Register a THREE.Light, THREE.Material (updates emissiveIntensity/opacity),
     * or custom callback fn(effectiveIntensity, factor).
     */
    add(target, baseIntensity = 1, group = 'default') {
      const entry = { target, baseIntensity, group };
      entries.push(entry);
      return entry;
    },
    /** Apply a scalar factor (0 = off, 1 = full nominal intensity) to a named group. */
    setGroup(group, factor) {
      lastCount = -1;
      for (const e of entries) {
        if (e.group !== group) continue;
        applyEntry(e, factor);
      }
    },
    /** Apply a scalar factor to every registered entry. */
    setAll(factor) {
      lastCount = -1;
      for (const e of entries) applyEntry(e, factor);
    },
    /** Convenience: nightAmount in [0..1] drives runway/taxiway/apron/terminal/road lights. */
    setNight(nightAmount, visibilityBoost = 0) {
      const n = Math.max(0, Math.min(1, nightAmount));
      const boost = Math.max(0, Math.min(1, visibilityBoost));
      if (entries.length === lastCount && Math.abs(n - lastNight) < 0.002 && Math.abs(boost - lastBoost) < 0.002) return;
      lastNight = n;
      lastBoost = boost;
      lastCount = entries.length;
      const airside = Math.min(1, Math.max(n, boost * 0.9));
      const landside = Math.min(1, Math.max(n * 0.95, boost * 0.45));
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const factor = e.group === 'beacon'
          ? 0.45 + airside * 0.55
          : (e.group === 'runway' || e.group === 'taxiway' || e.group === 'approach' || e.group === 'apron')
            ? airside
            : landside;
        applyEntry(e, factor);
      }
    },
    /** Convert sun elevation (radians) into a smooth night factor and apply. */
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
