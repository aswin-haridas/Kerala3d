import { closestOnSegment } from '../geometry/polyline.js';

export function playerGuidance(car, segments, boxes) {
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const look = 6 + Math.max(0, car.speed) * 0.5;
  const x = car.x + sin * look, z = car.z + cos * look;
  let best = Infinity, steer = null;
  for (const { a, b, halfWidth, owner } of segments) {
    const p = closestOnSegment(x, z, a, b);
    const alignment = Math.cos(p.yaw - car.heading);
    if (Math.abs(alignment) < 0.5 || p.distance > halfWidth + 3) continue;
    const direction = Math.sign(alignment);
    const offset = owner?.carriagewayOffset ?? Math.min(1.6, halfWidth * 0.34);
    const dx = p.x + Math.cos(p.yaw) * direction * offset - car.x;
    const dz = p.z - Math.sin(p.yaw) * direction * offset - car.z;
    const forward = dx * sin + dz * cos;
    if (forward < look * 0.6) continue;
    const lateral = dx * cos - dz * sin;
    const score = Math.hypot(lateral, forward - look) + 4 * (1 - Math.abs(alignment));
    if (score >= best) continue;
    best = score;
    steer = Math.max(-1, Math.min(1, Math.atan2(5.12 * lateral, dx * dx + dz * dz) * (1 + 0.07 * car.speed) / 0.6));
  }
  if (steer === null) return null;
  let gap = Infinity, leaderSpeed = 0;
  for (const box of boxes) {
    const dx = box.x - car.x, dz = box.z - car.z;
    const forward = dx * sin + dz * cos;
    const angle = (box.r ?? 0) - car.heading;
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    if (forward <= 0 || Math.abs(dx * cos - dz * sin) > 1 + c * box.hw + s * box.hd) continue;
    const room = forward - 2.17 - s * box.hw - c * box.hd;
    if (room >= gap || room > 40) continue;
    gap = room;
    leaderSpeed = (box.vx ?? 0) * sin + (box.vz ?? 0) * cos;
  }
  return { steer, gap, leaderSpeed, cruise: 8 - 4 * Math.abs(steer) };
}

export function playerPedal(speed, guide, action) {
  const stop = !guide || guide.gap <= 1.5 + speed * speed / 16;
  if (stop || speed > guide.cruise + 0.5 || action === 'brake') return speed > 0.05 ? -1 : 0;
  if (action === 'accelerate' && speed < guide.cruise) return 1;
  return 0;
}
