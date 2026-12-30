import { REDLINE_RPM } from '../drive/engine.js';

const SHIFT_SHARE = 5500 / REDLINE_RPM;

export function gearName(car, engine, handbrake) {
  if (handbrake) return 'P';
  if (!car.engineOn) return 'N';
  return car.speed < -0.15 ? 'R' : String(engine.gear + 1);
}

export const revShare = (car, engine, starting) => (
  car.engineOn || starting ? Math.max(0, Math.min(1, engine.rpm / REDLINE_RPM)) : 0
);

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

export function nextSway(sway, car, speedGained) {
  const kick = Math.min(1, (car.impact || 0) / 8) * 14;
  const targetX = clamp(-car.yawRate * car.speed * 0.4, 4);
  const targetY = clamp(speedGained * 22, 5) + kick;
  return {
    x: sway.x + (targetX - sway.x) * 0.1,
    y: sway.y + (targetY - sway.y) * (kick ? 0.6 : 0.1),
  };
}

export function createDrivingHud(root, swaying) {
  const speedo = root.querySelector('.speedo');
  const speed = root.querySelector('.speedo-speed');
  const gear = root.querySelector('.speedo-gear');
  const revs = root.querySelector('.speedo-revs span');
  const start = root.querySelector('.start-prompt');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const shown = {};
  let sway = { x: 0, y: 0 };
  let lastSpeed = 0;

  const changed = (key, value) => {
    if (shown[key] === value) return false;
    shown[key] = value;
    return true;
  };

  function lean(car) {
    if (calm.matches) return;
    sway = nextSway(sway, car, car.speed - lastSpeed);
    lastSpeed = car.speed;
    const x = sway.x.toFixed(1);
    const y = sway.y.toFixed(1);
    if (!changed('sway', x + y)) return;
    for (const element of swaying) {
      element.style.setProperty('--sway-x', x);
      element.style.setProperty('--sway-y', y);
    }
  }

  return (car, engine, { mapView, starting, handbrake }) => {
    if (changed('hidden', mapView)) root.hidden = mapView;
    if (mapView) return;
    lean(car);
    const kmh = Math.round(Math.abs(car.speed) * 3.6);
    const name = gearName(car, engine, handbrake);
    const share = Math.round(revShare(car, engine, starting) * 200) / 200;
    const newSpeed = changed('speed', kmh);
    const newGear = changed('gear', name);
    if (newSpeed) speed.textContent = kmh;
    if (newGear) gear.textContent = name;
    if (newSpeed || newGear) speedo.setAttribute('aria-label', `${kmh} kilometres per hour, ${handbrake ? 'handbrake on' : `gear ${name}`}`);
    if (changed('share', share)) revs.style.transform = `scaleX(${share})`;
    if (changed('hot', share >= SHIFT_SHARE)) speedo.classList.toggle('hot', shown.hot);
    if (changed('handbrake', handbrake)) speedo.classList.toggle('braked', handbrake);
    if (changed('prompt', !car.engineOn && !starting)) start.hidden = !shown.prompt;
  };
}
