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
    drawTyre(ctx, w, h, { base: '#3c3d40', groove: '#111213', ring: '#4b4d51', letter: '#b4b6b8' });
  }, true, 2);
  const bumpMap = makeCanvas(512, 256, (ctx, w, h) => {
    drawTyre(ctx, w, h, { base: '#999999', groove: '#000000', ring: '#c4c4c4', letter: '#ffffff' });
  }, false, 1);
  map.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapS = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function createCarShadowTexture() {
  return makeCanvas(128, 256, (ctx) => {
    ctx.filter = 'blur(10px)';
    ctx.fillStyle = 'rgba(0,0,0,0.95)';
    ctx.fillRect(28, 31, 72, 194);
  }, true, 1);
}
