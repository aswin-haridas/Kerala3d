import * as THREE from 'three';

const MAX_SEGMENTS = 1200;
const MIN_STEP = 0.22;
const MAX_GAP = 3.0;
const TREAD_TILE = 0.6;
const LIFT = 0.026;
const RUBBER_RGB = [0.015, 0.015, 0.018];
const DIRT_RGB = [0.09, 0.05, 0.025];

const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Soft longitudinal tread texture so marks read as rubber rather than flat bars. */
function createMarkTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Feathered outer shoulders with subtle twin tread grooves.
  const across = ctx.createLinearGradient(0, 0, 32, 0);
  across.addColorStop(0.0, 'rgba(255,255,255,0)');
  across.addColorStop(0.14, 'rgba(255,255,255,0.85)');
  across.addColorStop(0.32, 'rgba(255,255,255,1)');
  across.addColorStop(0.38, 'rgba(255,255,255,0.35)');
  across.addColorStop(0.45, 'rgba(255,255,255,0.95)');
  across.addColorStop(0.55, 'rgba(255,255,255,0.95)');
  across.addColorStop(0.62, 'rgba(255,255,255,0.35)');
  across.addColorStop(0.68, 'rgba(255,255,255,1)');
  across.addColorStop(0.86, 'rgba(255,255,255,0.85)');
  across.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, 32, 32);

  // Subtle cross-siping breakup along travel direction.
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  for (let y = 0; y < 32; y += 8) ctx.fillRect(4, y, 24, 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** How dark a tyre mark should be (0..0.72) from arcade car or mountain wheel state. */
export function markStrength({ speed = 0, slip = 0, accel = 0, braking = false, handbrake = false, rear = false, offRoad = false, wheel = null }) {
  if (wheel) {
    if (!wheel.contact) return 0;
    const wheelSlip = clamp01((wheel.slip - 0.8) / 3.5);
    const mud = wheel.ground.mud > 0.15 ? 0.35 + 0.3 * wheel.ground.mud : 0;
    const rut = wheel.sink > 0.008 ? clamp01(wheel.sink / 0.05) * 0.45 : 0;
    return Math.min(0.72, Math.max(wheelSlip * 0.65, mud, rut));
  }
  const absSpeed = Math.abs(speed);
  if (absSpeed < 0.5) return 0;
  const lateral = clamp01((Math.abs(slip) - 1.0) / 3.5);
  const locked = handbrake && rear ? clamp01((absSpeed - 0.5) / 2.5) : 0;
  const hardBrake = braking && absSpeed > 3 ? clamp01((-accel - 7.5) / 6) : 0;
  const dirt = offRoad ? clamp01(absSpeed / 6) * 0.28 : 0;
  return Math.min(0.65, Math.max(locked * 0.62, lateral * (rear ? 0.58 : 0.45), hardBrake * 0.48, dirt));
}

/** Single-draw-call ring buffer of world-space tyre mark ribbons. */
export function createTyreMarks(scene, maxSegments = MAX_SEGMENTS) {
  const positions = new Float32Array(maxSegments * 4 * 3);
  const uvs = new Float32Array(maxSegments * 4 * 2);
  const colors = new Float32Array(maxSegments * 4 * 4);
  const indices = new Uint32Array(maxSegments * 6);
  for (let s = 0; s < maxSegments; s++) {
    const b = s * 4;
    const o = s * 6;
    indices[o] = b;
    indices[o + 1] = b + 2;
    indices[o + 2] = b + 1;
    indices[o + 3] = b + 1;
    indices[o + 4] = b + 2;
    indices[o + 5] = b + 3;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  const colorAttr = new THREE.BufferAttribute(colors, 4);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', uvAttr);
  geometry.setAttribute('color', colorAttr);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, 0);

  const map = createMarkTexture();
  const material = new THREE.MeshBasicMaterial({
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'tyre-marks';
  scene.add(mesh);

  const trails = new Map();
  let head = 0;
  let filled = 0;
  let dirty = false;

  function setVertex(slot, corner, x, y, z, u, v, rgb, alpha) {
    const i = slot * 4 + corner;
    const p = i * 3;
    positions[p] = x;
    positions[p + 1] = y;
    positions[p + 2] = z;
    const t = i * 2;
    uvs[t] = u;
    uvs[t + 1] = v;
    const c = i * 4;
    colors[c] = rgb[0];
    colors[c + 1] = rgb[1];
    colors[c + 2] = rgb[2];
    colors[c + 3] = alpha;
  }

  function pushQuad(trail, x, y, z, halfWidth, rgb, alpha) {
    const dx = x - trail.x;
    const dz = z - trail.z;
    const dist = Math.hypot(dx, dz);
    if (dist < MIN_STEP) return false;
    if (dist > MAX_GAP) {
      trail.x = x;
      trail.y = y;
      trail.z = z;
      trail.hasEdges = false;
      trail.alpha = 0;
      trail.v = 0;
      return false;
    }
    const rx = (dz / dist) * halfWidth;
    const rz = (-dx / dist) * halfWidth;
    const plx = trail.hasEdges ? trail.lx : x - dx - rx;
    const ply = trail.hasEdges ? trail.ly : trail.y;
    const plz = trail.hasEdges ? trail.lz : z - dz - rz;
    const prx = trail.hasEdges ? trail.rx : x - dx + rx;
    const pry = trail.hasEdges ? trail.ry : trail.y;
    const prz = trail.hasEdges ? trail.rz : z - dz + rz;
    const clx = x - rx;
    const clz = z - rz;
    const crx = x + rx;
    const crz = z + rz;
    const nextV = trail.v + dist / TREAD_TILE;

    setVertex(head, 0, plx, ply, plz, 0, trail.v, trail.rgb, trail.alpha);
    setVertex(head, 1, prx, pry, prz, 1, trail.v, trail.rgb, trail.alpha);
    setVertex(head, 2, clx, y, clz, 0, nextV, rgb, alpha);
    setVertex(head, 3, crx, y, crz, 1, nextV, rgb, alpha);

    head = (head + 1) % maxSegments;
    filled = Math.min(maxSegments, filled + 1);
    trail.x = x;
    trail.y = y;
    trail.z = z;
    trail.lx = clx;
    trail.ly = y;
    trail.lz = clz;
    trail.rx = crx;
    trail.ry = y;
    trail.rz = crz;
    trail.hasEdges = true;
    trail.v = nextV;
    trail.rgb = rgb;
    trail.alpha = alpha;
    dirty = true;
    return true;
  }

  /**
   * Feeds wheel ground contacts: `{ id, x, y, z, width, strength, dirt }`.
   * Starts and ends each skid with alpha 0 so marks feather cleanly.
   */
  function step(contacts) {
    dirty = false;
    for (let i = 0; i < contacts.length; i++) {
      const contact = contacts[i];
      const { id, x, y, z, width = 0.22, strength = 0, dirt = false } = contact;
      const liftedY = y + LIFT;
      const rgb = dirt ? DIRT_RGB : RUBBER_RGB;
      const trail = trails.get(id);
      if (strength <= 0.01) {
        if (trail?.hasEdges) {
          pushQuad(trail, x, liftedY, z, width * 0.5, trail.rgb, 0);
          trails.delete(id);
        }
        continue;
      }
      if (!trail) {
        trails.set(id, {
          x, y: liftedY, z, lx: x, ly: liftedY, lz: z, rx: x, ry: liftedY, rz: z,
          hasEdges: false, v: 0, rgb, alpha: 0,
        });
        continue;
      }
      pushQuad(trail, x, liftedY, z, width * 0.5, rgb, strength);
    }
    if (dirty) {
      posAttr.needsUpdate = true;
      uvAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      geometry.setDrawRange(0, filled * 6);
    }
  }

  function breakAll() {
    trails.clear();
  }

  function clear() {
    trails.clear();
    head = 0;
    filled = 0;
    geometry.setDrawRange(0, 0);
  }

  return { mesh, step, breakAll, clear, count: () => filled };
}
