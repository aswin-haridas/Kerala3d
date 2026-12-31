import * as THREE from 'three';

function makeCanvas(w, h, draw, srgb = true, anisotropy = 2) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Seamless tileable 2D fBM value noise (values in 0..1)
function paintFbm(ctx, w, h, seed, { baseFreq = 8, octaves = 4, colorFn }) {
  const hash = (ix, iy, p) => {
    const x = ((ix % p) + p) % p;
    const y = ((iy % p) + p) % p;
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const vnoise = (u, v, p) => {
    const x = u * p, y = v * p;
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, p), b = hash(ix + 1, iy, p);
    const c = hash(ix, iy + 1, p), d = hash(ix + 1, iy + 1, p);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };

  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  for (let py = 0; py < h; py++) {
    const v = py / h;
    for (let px = 0; px < w; px++) {
      const u = px / w;
      let val = 0, amp = 0.5, norm = 0, freq = baseFreq;
      for (let o = 0; o < octaves; o++) {
        val += amp * vnoise(u, v, freq);
        norm += amp;
        amp *= 0.5;
        freq *= 2;
      }
      const n = val / norm;
      const i = (py * w + px) * 4;
      colorFn(data, i, n, px, py);
    }
  }
  ctx.putImageData(img, 0, 0);
}

// Seamless Sobel height-to-tangent-space normal map generator (linear / NoColorSpace)
function heightToNormalMap(heightCanvas, strength = 2.2) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  const dstImg = octx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);

      const i = (y * w + x) * 4;
      dst[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  octx.putImageData(dstImg, 0, 0);

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createNarrowRoadPBR() {
  const rand = seededRand(101);
  const map = makeCanvas(512, 512, (ctx, w, h) => {
    // Weathered grey-charcoal Kerala tar road with seamless fBM variation
    paintFbm(ctx, w, h, 101, {
      baseFreq: 6,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(52 + n * 42);
        d[i] = v;
        d[i + 1] = v + 1;
        d[i + 2] = v;
        d[i + 3] = 255;
      },
    });

    for (let i = 0; i < 16000; i++) {
      const v = 54 + Math.floor(rand() * 38);
      ctx.fillStyle = `rgba(${v},${v + 1},${v},${0.16 + rand() * 0.28})`;
      ctx.fillRect(rand() * w, rand() * h, rand() < 0.7 ? 2 : 3, 2);
    }

    // Muddy dusty shoulders
    const leftEdge = ctx.createLinearGradient(0, 0, 56, 0);
    leftEdge.addColorStop(0, 'rgba(116,98,74,0.8)');
    leftEdge.addColorStop(0.55, 'rgba(98,86,70,0.34)');
    leftEdge.addColorStop(1, 'rgba(71,73,75,0)');
    ctx.fillStyle = leftEdge;
    ctx.fillRect(0, 0, 56, h);

    const rightEdge = ctx.createLinearGradient(w, 0, w - 56, 0);
    rightEdge.addColorStop(0, 'rgba(116,98,74,0.8)');
    rightEdge.addColorStop(0.55, 'rgba(98,86,70,0.34)');
    rightEdge.addColorStop(1, 'rgba(71,73,75,0)');
    ctx.fillStyle = rightEdge;
    ctx.fillRect(w - 56, 0, 56, h);

    // Faint weathered white edge stripes (no center divider on Ambattukavu-Kunnathery Rd)
    ctx.fillStyle = 'rgba(220,222,218,0.62)';
    ctx.fillRect(36, 0, 6, h);
    ctx.fillRect(w - 42, 0, 6, h);

    // Subtle patch repairs
    ctx.fillStyle = 'rgba(48,50,52,0.3)';
    ctx.fillRect(140, 60, 110, 95);
    ctx.fillRect(270, 310, 130, 105);

    // Faint micro-cracks in weathered tarmac
    ctx.strokeStyle = 'rgba(26,28,30,0.52)';
    ctx.lineWidth = 1.2;
    for (let c = 0; c < 7; c++) {
      let cx = 60 + rand() * (w - 120);
      let cy = rand() * h;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) {
        cx += (rand() - 0.5) * 22;
        cy += 10 + rand() * 18;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }, true);

  const bumpMap = makeCanvas(512, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 103, {
      baseFreq: 16,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(70 + n * 120);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
    // Fine aggregate grit
    for (let i = 0; i < 6000; i++) {
      const v = 50 + Math.floor(rand() * 170);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
  }, false);

  const normalMap = heightToNormalMap(bumpMap.image, 2.2);

  const roughnessMap = makeCanvas(512, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 107, {
      baseFreq: 5,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(145 + n * 105);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
    // Slightly smoother tire/oil tracks along travel axis
    const drawTrack = (cx) => {
      const g = ctx.createLinearGradient(cx - 46, 0, cx + 46, 0);
      g.addColorStop(0, 'rgba(110,110,110,0)');
      g.addColorStop(0.5, 'rgba(95,95,95,0.48)');
      g.addColorStop(1, 'rgba(110,110,110,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 46, 0, 92, h);
    };
    drawTrack(w * 0.34);
    drawTrack(w * 0.66);
  }, false);

  [map, bumpMap, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 14);
  });
  return { map, bumpMap, normalMap, roughnessMap };
}

export function createMossyWallPBR() {
  const rand = seededRand(202);
  const map = makeCanvas(512, 256, (ctx, w, h) => {
    paintFbm(ctx, w, h, 202, {
      baseFreq: 6,
      octaves: 4,
      colorFn: (d, i, n) => {
        const base = 112 + n * 78;
        // Blend greenish-brown monsoon algae in low-noise pockets
        const moss = Math.max(0, 0.52 - n) * 1.4;
        d[i] = Math.round(base * (1 - moss * 0.45));
        d[i + 1] = Math.round((base + 3) * (1 - moss * 0.32));
        d[i + 2] = Math.round((base - 5) * (1 - moss * 0.55));
        d[i + 3] = 255;
      },
    });

    // Monsoon algae / moss staining near top & bottom + subtle bottom AO gradient
    const topMoss = ctx.createLinearGradient(0, 0, 0, 95);
    topMoss.addColorStop(0, 'rgba(46,54,38,0.72)');
    topMoss.addColorStop(1, 'rgba(46,54,38,0)');
    ctx.fillStyle = topMoss;
    ctx.fillRect(0, 0, w, 95);

    const botMoss = ctx.createLinearGradient(0, h, 0, h - 82);
    botMoss.addColorStop(0, 'rgba(34,32,26,0.78)');
    botMoss.addColorStop(0.35, 'rgba(54,56,42,0.52)');
    botMoss.addColorStop(1, 'rgba(54,56,42,0)');
    ctx.fillStyle = botMoss;
    ctx.fillRect(0, h - 82, w, 82);

    // Faint laterite warmth patches beneath weathered plaster
    for (let p = 0; p < 10; p++) {
      const px = rand() * w;
      const py = 20 + rand() * (h - 40);
      const r = 18 + rand() * 34;
      const rg = ctx.createRadialGradient(px, py, 2, px, py, r);
      rg.addColorStop(0, `rgba(128,74,50,${0.12 + rand() * 0.14})`);
      rg.addColorStop(1, 'rgba(128,74,50,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }

    // Vertical rain streaks
    for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = `rgba(38,44,34,${0.07 + rand() * 0.16})`;
      ctx.fillRect(x, 0, 2 + rand() * 5, 48 + rand() * 145);
    }
  }, true);

  const bumpMap = makeCanvas(512, 256, (ctx, w, h) => {
    paintFbm(ctx, w, h, 205, {
      baseFreq: 12,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(70 + n * 128);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
    // Subtle plaster block joints
    ctx.strokeStyle = 'rgba(40,40,40,0.28)';
    ctx.lineWidth = 2;
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }, false);

  const normalMap = heightToNormalMap(bumpMap.image, 2.4);

  const roughnessMap = makeCanvas(256, 128, (ctx, w, h) => {
    paintFbm(ctx, w, h, 209, {
      baseFreq: 6,
      octaves: 3,
      colorFn: (d, i, n) => {
        const v = Math.round(180 + n * 65);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
  }, false);

  [map, bumpMap, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 1);
  });
  return { map, bumpMap, normalMap, roughnessMap };
}

export function createMalayalamWallAdTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#edece6';
    ctx.fillRect(0, 0, w, h);

    // Bold red & lime Kerala hand-painted wall ad (inspired by real Ambattukavu wall)
    ctx.fillStyle = '#c81e1e';
    ctx.fillRect(28, 30, 320, 175);
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 5;
    ctx.strokeRect(28, 30, 320, 175);

    ctx.font = '900 108px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#111827';
    ctx.strokeText('ജാമ', 188, 122);
    ctx.fillStyle = '#c7f464';
    ctx.fillText('ജാമ', 188, 122);

    // Date note painted on right
    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('ഫെബ്രു', 428, 72);
    ctx.font = '900 34px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('20', 428, 108);
    ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('മാർച്ച് 18', 428, 146);

    // Bottom tagline band
    ctx.fillStyle = '#1f2937';
    ctx.font = '800 30px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('ആലുവയിൽ', 256, 230);

    // Weathering grime at bottom
    const grime = ctx.createLinearGradient(0, h, 0, h - 42);
    grime.addColorStop(0, 'rgba(60,55,42,0.52)');
    grime.addColorStop(1, 'rgba(60,55,42,0)');
    ctx.fillStyle = grime;
    ctx.fillRect(0, h - 42, w, 42);
  });
}

export function createTileRoofPBR() {
  const rand = seededRand(77);
  const map = makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4c1c10';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        const g = ctx.createLinearGradient(x, y, x + 32, y);
        const r = 138 + Math.floor(rand() * 44);
        const gr = 48 + Math.floor(rand() * 24);
        const b = 22 + Math.floor(rand() * 14);
        g.addColorStop(0, `rgb(${r - 40},${gr - 16},${Math.max(10, b - 10)})`);
        g.addColorStop(0.45, `rgb(${r},${gr},${b})`);
        g.addColorStop(0.7, `rgb(${r + 8},${gr + 4},${b + 4})`);
        g.addColorStop(1, `rgb(${r - 44},${gr - 18},${Math.max(10, b - 10)})`);
        ctx.fillStyle = g;
        ctx.fillRect(x + 2, y + 3, 28, 27);
        // Subtle monsoon moss in tile crevices
        if (rand() < 0.28) {
          ctx.fillStyle = `rgba(48,62,32,${0.25 + rand() * 0.28})`;
          ctx.fillRect(x + 1, y + 2, 30, 5 + rand() * 4);
        }
      }
      ctx.fillStyle = 'rgba(18,8,4,0.52)';
      ctx.fillRect(0, y, w, 4);
    }
  }, true);

  const bumpMap = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#242424';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      for (let x = 0; x < w; x += 16) {
        const g = ctx.createLinearGradient(x, y, x + 16, y);
        g.addColorStop(0, '#2c2c2c');
        g.addColorStop(0.5, '#f6f6f6');
        g.addColorStop(1, '#2c2c2c');
        ctx.fillStyle = g;
        ctx.fillRect(x, y + 2, 16, 13);
      }
    }
  }, false);

  const normalMap = heightToNormalMap(bumpMap.image, 2.8);

  const roughnessMap = makeCanvas(256, 256, (ctx, w, h) => {
    paintFbm(ctx, w, h, 79, {
      baseFreq: 10,
      octaves: 3,
      colorFn: (d, i, n) => {
        const v = Math.round(165 + n * 70);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
  }, false);

  [map, bumpMap, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 2);
  });
  return { map, bumpMap, normalMap, roughnessMap };
}

export function createCorrugatedSheetPBR(colorA = '#1a365d', colorB = '#234a80') {
  const rand = seededRand(88);
  const map = makeCanvas(256, 256, (ctx, w, h) => {
    for (let x = 0; x < w; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, colorA);
      g.addColorStop(0.5, colorB);
      g.addColorStop(1, colorA);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, h);
    }
    // Subtle weathering / oxidation streaks
    for (let i = 0; i < 18; i++) {
      const sx = rand() * w;
      const sy = rand() * h * 0.4;
      ctx.fillStyle = `rgba(92,58,38,${0.06 + rand() * 0.1})`;
      ctx.fillRect(sx, sy, 2 + rand() * 6, 40 + rand() * 140);
    }
  }, true);
  const bumpMap = makeCanvas(256, 256, (ctx, w, h) => {
    for (let x = 0; x < w; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#202020');
      g.addColorStop(0.5, '#f2f2f2');
      g.addColorStop(1, '#202020');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, h);
    }
  }, false);
  const normalMap = heightToNormalMap(bumpMap.image, 2.6);
  const roughnessMap = makeCanvas(256, 256, (ctx, w, h) => {
    paintFbm(ctx, w, h, 89, {
      baseFreq: 8,
      octaves: 3,
      colorFn: (d, i, n) => {
        const v = Math.round(95 + n * 105);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
  }, false);
  [map, bumpMap, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 2);
  });
  return { map, bumpMap, normalMap, roughnessMap };
}

export function createDrainSlabTexture() {
  const tex = makeCanvas(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#9b968d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(42,39,34,0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w / 2 - 4, h - 4);
    ctx.strokeRect(w / 2 + 2, 2, w / 2 - 4, h - 4);
    for (let i = 0; i < 2400; i++) {
      const v = 120 + Math.floor(Math.random() * 55);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.28)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 20);
  return tex;
}

const MAX_SIGN_WIDTH = 512;
const _signCache = new Map();

export function createSignTexture({
  bg = '#14532d',
  fg = '#ffffff',
  accent = '#fde047',
  title = 'ABC DAYCARE',
  sub = '& PLAY SCHOOL',
  w = 768,
  h = 256,
}) {
  const key = `${bg}|${fg}|${accent}|${title}|${sub}|${w}|${h}`;
  if (_signCache.has(key)) return _signCache.get(key);
  const scale = Math.min(1, MAX_SIGN_WIDTH / w);
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const tex = makeCanvas(cw, ch, (ctx) => {
    ctx.scale(scale, scale);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.font = '800 68px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(title, w / 2, sub ? h * 0.38 : h * 0.5);
    if (sub) {
      ctx.fillStyle = accent;
      ctx.font = '700 48px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(sub, w / 2, h * 0.72);
    }
  }, true, 2);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.addEventListener('dispose', () => _signCache.delete(key));
  _signCache.set(key, tex);
  return tex;
}

export function createConcretePBR() {
  const rand = seededRand(99);
  const map = makeCanvas(256, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 99, {
      baseFreq: 8,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(104 + n * 70);
        d[i] = v;
        d[i + 1] = v + 1;
        d[i + 2] = v - 2;
        d[i + 3] = 255;
      },
    });
    // Subtle formwork seam lines & dampness stains
    ctx.strokeStyle = 'rgba(62,64,60,0.3)';
    ctx.lineWidth = 2;
    for (let y = 64; y < h; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const dx = rand() * w;
      const dy = rand() * h;
      const r = 24 + rand() * 48;
      const rg = ctx.createRadialGradient(dx, dy, 4, dx, dy, r);
      rg.addColorStop(0, 'rgba(64,68,62,0.28)');
      rg.addColorStop(1, 'rgba(64,68,62,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(dx - r, dy - r, r * 2, r * 2);
    }
  }, true);
  const bumpMap = makeCanvas(256, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 100, {
      baseFreq: 14,
      octaves: 4,
      colorFn: (d, i, n) => {
        const v = Math.round(75 + n * 110);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
    ctx.strokeStyle = 'rgba(42,42,42,0.45)';
    ctx.lineWidth = 2;
    for (let y = 64; y < h; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }, false);
  const normalMap = heightToNormalMap(bumpMap.image, 2.0);
  const roughnessMap = makeCanvas(256, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 105, {
      baseFreq: 6,
      octaves: 3,
      colorFn: (d, i, n) => {
        const v = Math.round(160 + n * 80);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      },
    });
  }, false);
  return { map, bumpMap, normalMap, roughnessMap };
}

export function createGrassBladeTexture() {
  const rand = seededRand(404);
  return makeCanvas(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 11; i++) {
      const bx = 18 + (i / 10) * (w - 36) + (rand() - 0.5) * 8;
      const bw = 5 + rand() * 5;
      const bh = 68 + rand() * 52;
      const bend = (rand() - 0.5) * 34;
      const g = ctx.createLinearGradient(bx, h, bx + bend, h - bh);
      g.addColorStop(0, '#1a3b14');
      g.addColorStop(0.45, '#336d22');
      g.addColorStop(1, '#71b63b');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.5, h);
      ctx.quadraticCurveTo(bx + bend * 0.35 - bw * 0.25, h - bh * 0.55, bx + bend, h - bh);
      ctx.quadraticCurveTo(bx + bend * 0.35 + bw * 0.25, h - bh * 0.55, bx + bw * 0.5, h);
      ctx.closePath();
      ctx.fill();
    }
  }, true);
}

export function createPalmFrondTexture() {
  return makeCanvas(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#477026';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w / 2, h);
    ctx.lineTo(w / 2, 10);
    ctx.stroke();

    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      const y = h * (0.94 - t * 0.88);
      const len = Math.sin(Math.pow(t, 0.72) * Math.PI) * (w * 0.46) + 8;
      [-1, 1].forEach((side) => {
        ctx.fillStyle = i % 2 === 0 ? '#2b6724' : '#36782d';
        ctx.beginPath();
        ctx.moveTo(w / 2, y);
        ctx.quadraticCurveTo(w / 2 + side * len * 0.55, y - 10, w / 2 + side * len, y + 18);
        ctx.quadraticCurveTo(w / 2 + side * len * 0.45, y + 6, w / 2, y + 7);
        ctx.closePath();
        ctx.fill();
      });
    }
  }, true);
}

export function createPalmBarkTexture() {
  const tex = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#6b5845';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 14) {
      ctx.fillStyle = 'rgba(38,29,21,0.44)';
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = 'rgba(155,134,112,0.22)';
      ctx.fillRect(0, y + 4, w, 3);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 6);
  return tex;
}

function drawTyreTread(ctx, w, top, height, grooveColor) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, w, height);
  ctx.clip();
  ctx.strokeStyle = grooveColor;

  ctx.lineWidth = height * 0.045;
  [0.27, 0.42, 0.58, 0.73].forEach((f) => {
    ctx.beginPath();
    ctx.moveTo(0, top + height * f);
    ctx.lineTo(w, top + height * f);
    ctx.stroke();
  });

  const pitch = w / 48;
  ctx.lineWidth = pitch * 0.2;
  for (let i = -2; i < 50; i++) {
    const x = i * pitch;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + pitch * 0.9, top + height * 0.25);
    ctx.moveTo(x + pitch * 0.5, top + height * 0.3);
    ctx.lineTo(x + pitch, top + height * 0.39);
    ctx.moveTo(x + pitch * 0.5, top + height * 0.7);
    ctx.lineTo(x + pitch, top + height * 0.61);
    ctx.moveTo(x, top + height);
    ctx.lineTo(x + pitch * 0.9, top + height * 0.75);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTyreSidewall(ctx, w, height, ringColor, letterColor) {
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = height * 0.025;
  [0.1, 0.16, 0.74, 0.8, 0.92].forEach((f) => {
    ctx.beginPath();
    ctx.moveTo(0, height * f);
    ctx.lineTo(w, height * f);
    ctx.stroke();
  });
  ctx.fillStyle = letterColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${height * 0.4}px Arial, sans-serif`;
  ctx.fillText('KERALA GT', w * 0.27, height * 0.46);
  ctx.font = `700 ${height * 0.24}px Arial, sans-serif`;
  ctx.fillText('205/55 R15  88V  RADIAL', w * 0.75, height * 0.46);
}

function drawTyre(ctx, w, h, { base, groove, ring, letter }) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  drawTyreTread(ctx, w, h * 0.25, h * 0.5, groove);

  ctx.save();
  ctx.translate(0, h * 0.25);
  ctx.scale(1, -1);
  drawTyreSidewall(ctx, w, h * 0.25, ring, letter);
  ctx.restore();

  ctx.save();
  ctx.translate(w, h * 0.75);
  ctx.scale(-1, 1);
  drawTyreSidewall(ctx, w, h * 0.25, ring, letter);
  ctx.restore();
}

export function createTyrePBR() {
  const map = makeCanvas(512, 256, (ctx, w, h) => {
    drawTyre(ctx, w, h, { base: '#232427', groove: '#08090a', ring: '#303236', letter: '#a9abad' });
  }, true, 2);
  const bumpMap = makeCanvas(512, 256, (ctx, w, h) => {
    drawTyre(ctx, w, h, { base: '#999999', groove: '#000000', ring: '#c4c4c4', letter: '#ffffff' });
  }, false, 1);
  map.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapS = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function createGroundTexture() {
  const tex = makeCanvas(512, 512, (ctx, w, h) => {
    paintFbm(ctx, w, h, 314, {
      baseFreq: 6,
      octaves: 4,
      colorFn: (d, i, n) => {
        d[i] = Math.round(36 + n * 44);
        d[i + 1] = Math.round(58 + n * 58);
        d[i + 2] = Math.round(28 + n * 28);
        d[i + 3] = 255;
      },
    });
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(20, 20);
  return tex;
}

export function createCarShadowTexture() {
  return makeCanvas(128, 256, (ctx) => {
    ctx.filter = 'blur(10px)';
    ctx.fillStyle = 'rgba(0,0,0,0.95)';
    ctx.fillRect(28, 31, 72, 194);
  }, true, 1);
}

export function createParapetStripeTexture() {
  const tex = makeCanvas(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#18181b';
    for (let x = 0; x < w; x += 64) {
      ctx.fillRect(x, 0, 32, h);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

export const STREETVIEW_TEXTURES = {
  metroStation: 'metro-station.jpg',
  nh544Shops: 'nh544-shops.jpg',
  mossyWall: 'mossy-wall.jpg',
  kunnatheryShop: 'kunnathery-shop.jpg',
  hotelHanata: 'hotel-hanata.jpg',
  keralaHouse: 'kerala-house.jpg',
  onroadBodyshop: 'onroad-bodyshop.jpg',
  asphaltSv: 'asphalt-sv.jpg',
};

let _svLoader = null;

export function loadStreetViewTexture(filename, { repeatX = 1, repeatY = 1, srgb = true, clamp = false } = {}) {
  if (!_svLoader) _svLoader = new THREE.TextureLoader();
  const tex = _svLoader.load(`textures/streetview/${filename}`);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const wrap = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}
