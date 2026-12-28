import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SURFACES_DIR = path.join(ROOT, 'public/textures/surfaces');
const NAMES = ['asphalt', 'laterite', 'plaster', 'rooftile', 'stained'];
const SIZE = 512;
const SMALL = 192;

function fft1d(re, im, invert) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((invert ? 2 : -2) * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
  if (invert) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function fft2d(re, im, size, invert) {
  const rowRe = new Float64Array(size);
  const rowIm = new Float64Array(size);
  for (let y = 0; y < size; y++) {
    const off = y * size;
    rowRe.set(re.subarray(off, off + size));
    rowIm.set(im.subarray(off, off + size));
    fft1d(rowRe, rowIm, invert);
    re.set(rowRe, off);
    im.set(rowIm, off);
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      rowRe[y] = re[y * size + x];
      rowIm[y] = im[y * size + x];
    }
    fft1d(rowRe, rowIm, invert);
    for (let y = 0; y < size; y++) {
      re[y * size + x] = rowRe[y];
      im[y * size + x] = rowIm[y];
    }
  }
}

function frankotChellappa(gx, gy, size) {
  const gxRe = Float64Array.from(gx);
  const gxIm = new Float64Array(size * size);
  const gyRe = Float64Array.from(gy);
  const gyIm = new Float64Array(size * size);
  fft2d(gxRe, gxIm, size, false);
  fft2d(gyRe, gyIm, size, false);

  const zRe = new Float64Array(size * size);
  const zIm = new Float64Array(size * size);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const wy = twoPi * ((y <= size / 2 ? y : y - size) / size);
    for (let x = 0; x < size; x++) {
      const wx = twoPi * ((x <= size / 2 ? x : x - size) / size);
      const denom = wx * wx + wy * wy;
      const i = y * size + x;
      if (denom < 1e-12) continue;
      // Z = (-i * (wx * Gx + wy * Gy)) / (wx^2 + wy^2)
      const numRe = wx * gxRe[i] + wy * gyRe[i];
      const numIm = wx * gxIm[i] + wy * gyIm[i];
      zRe[i] = numIm / denom;
      zIm[i] = -numRe / denom;
    }
  }
  fft2d(zRe, zIm, size, true);
  return zRe;
}

function normalizeToBytes(data) {
  const sorted = Float64Array.from(data).sort();
  const lo = sorted[Math.floor(sorted.length * 0.01)];
  const hi = sorted[Math.floor(sorted.length * 0.99)];
  const span = Math.max(1e-9, hi - lo);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round(((data[i] - lo) / span) * 255)));
  }
  return out;
}

function heightToNormalBytes(height, size, strength) {
  const out = Buffer.alloc(size * size * 3);
  const hAt = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 3;
      out[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
    }
  }
  return out;
}

function readRawRgb(file, size) {
  return execFileSync('python3', [
    '-c',
    `import sys; from PIL import Image; im = Image.open(sys.argv[1]).convert('RGB').resize((${size},${size}), Image.Resampling.LANCZOS); sys.stdout.buffer.write(im.tobytes())`,
    file,
  ], { maxBuffer: size * size * 4 });
}

function writeWebp(file, raw, size, mode, quality = 84) {
  execFileSync('python3', [
    '-c',
    `import sys; from PIL import Image; im = Image.frombytes('${mode}', (${size},${size}), sys.stdin.buffer.read()); im.save(sys.argv[1], 'WEBP', quality=${quality}, method=4)`,
    file,
  ], { input: raw });
}

function writeWebpSmall(srcFile, dstFile, size) {
  execFileSync('python3', [
    '-c',
    `import sys; from PIL import Image; Image.open(sys.argv[1]).resize((${size},${size}), Image.Resampling.LANCZOS).save(sys.argv[2], 'WEBP', quality=76, method=4)`,
    srcFile,
    dstFile,
  ]);
}

function tileableNoise(x, y, freq, seed) {
  const hash = (ix, iy) => {
    const px = ((ix % freq) + freq) % freq;
    const py = ((iy % freq) + freq) % freq;
    const v = Math.sin(px * 127.1 + py * 311.7 + seed * 74.7) * 43758.5453123;
    return v - Math.floor(v);
  };
  const sx = x * freq;
  const sy = y * freq;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) * (1 - ux) + hash(ix + 1, iy) * ux;
  const bot = hash(ix, iy + 1) * (1 - ux) + hash(ix + 1, iy + 1) * ux;
  return top * (1 - uy) + bot * uy;
}

for (const name of NAMES) {
  const normalPath = path.join(SURFACES_DIR, `${name}-normal.webp`);
  const depthPath = path.join(SURFACES_DIR, `${name}-depth.webp`);
  const depthSmallPath = path.join(SURFACES_DIR, `${name}-depth-small.webp`);
  const rgb = readRawRgb(normalPath, SIZE);
  const gx = new Float64Array(SIZE * SIZE);
  const gy = new Float64Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const nx = (rgb[i * 3] / 255) * 2 - 1;
    const ny = (rgb[i * 3 + 1] / 255) * 2 - 1;
    const nz = Math.max(0.15, (rgb[i * 3 + 2] / 255) * 2 - 1);
    gx[i] = -nx / nz;
    gy[i] = ny / nz;
  }
  const height = frankotChellappa(gx, gy, SIZE);
  const depthBytes = normalizeToBytes(height);
  writeWebp(depthPath, depthBytes, SIZE, 'L', 82);
  writeWebpSmall(depthPath, depthSmallPath, SMALL);
  console.log(`Generated ${name}-depth.webp and ${name}-depth-small.webp`);
}

// Seamless procedural sand (Aluva Manappuram river ripples + fine grain)
{
  const h = new Float64Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const warp = tileableNoise(u, v, 6, 1) * 0.25 + tileableNoise(u, v, 12, 2) * 0.1;
      const ripple = Math.sin((u * 10 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const grain = tileableNoise(u, v, 64, 3) * 0.18 + tileableNoise(u, v, 128, 4) * 0.12;
      h[y * SIZE + x] = ripple * 0.72 + grain;
    }
  }
  const dPath = path.join(SURFACES_DIR, 'sand-depth.webp');
  const nPath = path.join(SURFACES_DIR, 'sand-normal.webp');
  writeWebp(dPath, normalizeToBytes(h), SIZE, 'L', 82);
  writeWebpSmall(dPath, path.join(SURFACES_DIR, 'sand-depth-small.webp'), SMALL);
  writeWebp(nPath, heightToNormalBytes(h, SIZE, 8.0), SIZE, 'RGB', 82);
  writeWebpSmall(nPath, path.join(SURFACES_DIR, 'sand-normal-small.webp'), SMALL);
  console.log('Generated sand normal & depth maps');
}

// Seamless procedural gravel (railway & metro yard ballast)
{
  const h = new Float64Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const coarse = Math.abs(tileableNoise(u, v, 24, 11) - 0.5) * 2;
      const med = tileableNoise(u, v, 48, 12);
      const fine = tileableNoise(u, v, 96, 13);
      h[y * SIZE + x] = coarse * 0.5 + med * 0.35 + fine * 0.15;
    }
  }
  const dPath = path.join(SURFACES_DIR, 'gravel-depth.webp');
  const nPath = path.join(SURFACES_DIR, 'gravel-normal.webp');
  writeWebp(dPath, normalizeToBytes(h), SIZE, 'L', 82);
  writeWebpSmall(dPath, path.join(SURFACES_DIR, 'gravel-depth-small.webp'), SMALL);
  writeWebp(nPath, heightToNormalBytes(h, SIZE, 14.0), SIZE, 'RGB', 82);
  writeWebpSmall(nPath, path.join(SURFACES_DIR, 'gravel-normal-small.webp'), SMALL);
  console.log('Generated gravel normal & depth maps');
}
