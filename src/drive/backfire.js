import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTexture } from '../zones/materials.js';

const FLASH_SECONDS = 0.12;
const PIPES = [0.36, 0.47];
const PIPE_HEIGHT = 0.22;
const PIPE_END = -2.13;

const glowTexture = () => createTexture(128, 128, (ctx) => {
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(0.25, '#ffb45a');
  glow.addColorStop(0.6, '#7a2a08');
  glow.addColorStop(1, '#000000');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
});

const flameTexture = () => createTexture(64, 128, (ctx) => {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 64, 128);
  ctx.filter = 'blur(4px)';
  [['#c2410c', 22, 6], ['#fb923c', 15, 30], ['#dbeafe', 8, 72]].forEach(([color, width, tip]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(32 - width / 2, 126);
    ctx.quadraticCurveTo(32 - width, 84, 32, tip);
    ctx.quadraticCurveTo(32 + width, 84, 32 + width / 2, 126);
    ctx.fill();
  });
});

const flameGeometry = () => mergeGeometries(PIPES.flatMap((x) => [0, Math.PI / 2].map((turn) => (
  new THREE.PlaneGeometry(0.34, 1).translate(0, 0.5, 0).rotateY(turn).rotateX(-Math.PI / 2).translate(x, 0, 0)
))));

const fire = (map, brightness) => new THREE.MeshBasicMaterial({
  map, color: new THREE.Color().setScalar(brightness), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
});

export const flashStrength = (strength, age) => (age < FLASH_SECONDS ? strength * (1 - age / FLASH_SECONDS) ** 0.6 : 0);

export function createBackfire(car) {
  const glow = glowTexture();
  const flame = new THREE.Mesh(flameGeometry(), fire(flameTexture(), 7));
  const burst = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fire(glow, 4));
  const roadGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), fire(glow, 0.16));
  const middle = (PIPES[0] + PIPES[1]) / 2;
  flame.position.set(0, PIPE_HEIGHT, PIPE_END);
  burst.position.set(middle, PIPE_HEIGHT, PIPE_END - 0.06);
  roadGlow.position.set(middle, 0.03, PIPE_END - 0.5);
  const parts = [flame, burst, roadGlow];
  const pipes = new THREE.Group();
  parts.forEach((part) => { part.visible = false; });
  pipes.add(...parts);
  car.add(pipes);

  let strength = 0;
  let age = Infinity;
  let wasVisible = false;
  const tmpQuat = new THREE.Quaternion();
  return {
    fitTo([x, y, z] = [middle, PIPE_HEIGHT, PIPE_END]) {
      pipes.position.set(x - middle, y - PIPE_HEIGHT, z - PIPE_END);
      roadGlow.position.y = 0.03 - pipes.position.y;
    },
    fire(power) {
      strength = power;
      age = 0;
    },
    update(dt, camera) {
      const level = flashStrength(strength, age);
      age += dt;
      const visible = level > 0;
      if (visible !== wasVisible) {
        wasVisible = visible;
        for (let i = 0; i < parts.length; i++) parts[i].visible = visible;
      }
      if (!visible) return;
      const flicker = 0.8 + Math.random() * 0.4;
      flame.scale.set(1, 0.7 + level * 0.4, level * flicker);
      burst.scale.setScalar(0.35 + level * 0.55 * flicker);
      burst.quaternion.copy(car.getWorldQuaternion(tmpQuat).invert().multiply(camera.quaternion));
      roadGlow.scale.setScalar(0.5 + level * 0.6);
    },
  };
}
