import * as THREE from 'three';
import { grain } from '../dams/show.js';
import { createColliders } from '../geometry/grid.js';
import { heightsReady } from '../offroad/mountains.js';
import { view } from '../render/viewDistance.js';
import { heightAt } from '../world/mapData.js';
import { createWaterMaterial } from '../zones/water.js';
import { buildFall } from './falls.js';
import { buildLandmark } from './landmarks.js';
import { BUILT } from './sights.js';

const KEPT = 1500; // metres past the view before a sight is let go
const BRIDGES = { 'hanging-bridge': 61, arches: 46 }; // metres from the middle to each end
const CLIFF_PAST = 62;

/** White water: long streaks that thin out into gaps, for the falling curtains. */
function paintWater() {
  const [wide, tall] = [256, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [wide, tall];
  const context = canvas.getContext('2d');
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  context.fillStyle = 'rgba(214, 226, 230, 0.12)';
  context.fillRect(0, 0, wide, tall);
  for (let i = 0; i < 420; i++) {
    const [x, y, long, thick] = [random() * wide, random() * tall, 40 + random() * 170, 0.8 + random() * 4.5];
    const light = 196 + Math.round(random() * 59);
    for (const dy of [0, -tall]) {
      const streak = context.createLinearGradient(0, y + dy, 0, y + dy + long);
      streak.addColorStop(0, `rgba(${light}, ${light}, 255, 0)`);
      streak.addColorStop(0.4, `rgba(${light}, ${light}, 255, ${0.25 + random() * 0.45})`);
      streak.addColorStop(1, `rgba(${light}, ${light}, 255, 0)`);
      context.fillStyle = streak;
      context.fillRect(x, y + dy, thick, long);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function paintMist() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  const glow = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
  glow.addColorStop(0.5, 'rgba(255, 255, 255, 0.18)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** Shows the waterfalls, lighthouses and landmarks that are in view. */
export function createSights(scene, uTime) {
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0 });
  const stone = solid.clone();
  stone.map = grain();
  stone.bumpMap = stone.map;
  stone.bumpScale = 6;
  const river = createWaterMaterial(uTime);
  const curtains = [1, 1.45].map((speed) => ({
    speed,
    material: new THREE.MeshStandardMaterial({ map: paintWater(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 }),
  }));
  const spray = new THREE.SpriteMaterial({ map: paintMist(), transparent: true, depthWrite: false, opacity: 0.8 });
  const shown = new Map();

  function showFall(sight, group, boxes) {
    const [[ax, az], [bx, bz]] = sight.lip;
    const turn = Math.atan2(az - bz, bx - ax);
    const { cliff, curtains: sheets, river: above, pool, mist } = buildFall(sight);
    group.position.set((ax + bx) / 2, sight.top, (az + bz) / 2);
    group.rotation.y = turn;
    const rock = new THREE.Mesh(cliff, stone);
    rock.castShadow = rock.receiveShadow = true;
    group.add(rock, new THREE.Mesh(above, river), new THREE.Mesh(pool, river));
    sheets.forEach((sheet, i) => group.add(new THREE.Mesh(sheet, curtains[i].material)));
    const puffs = mist.map(({ x, y, z, size, phase }) => {
      const puff = new THREE.Sprite(spray);
      puff.position.set(x, y, z);
      puff.userData = { size, phase, y };
      group.add(puff);
      return puff;
    });
    boxes.add({ x: group.position.x, z: group.position.z, hw: sight.width / 2 + CLIFF_PAST, hd: 4, r: turn, tall: true });
    return puffs;
  }

  function showLandmark(sight, group, boxes) {
    const { geometry, colliders } = buildLandmark(sight);
    const { x, z, turn = 0, kind } = sight;
    const [along, across] = [Math.cos(turn), -Math.sin(turn)];
    const end = BRIDGES[kind];
    const ends = end ? [-1, 1].map((side) => heightAt(x + along * end * side, z + across * end * side)) : [];
    const y = kind === 'hanging-bridge' ? Math.max(...ends) - 5 : heightAt(x, z) - 0.2;
    group.position.set(x, y, z);
    group.rotation.y = turn;
    const mesh = new THREE.Mesh(geometry, solid);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    for (const box of colliders) boxes.add({ ...box, x: x + box.x * along + box.z * Math.sin(turn), z: z + box.x * across + box.z * Math.cos(turn), r: (box.r ?? 0) + turn });
    return [];
  }

  function show(sight) {
    const [group, boxes] = [new THREE.Group(), createColliders()];
    const puffs = (sight.kind === 'waterfall' ? showFall : showLandmark)(sight, group, boxes);
    scene.add(group);
    shown.set(sight, { group, boxes, puffs });
  }
  function hide(sight) {
    const { group } = shown.get(sight);
    scene.remove(group);
    group.traverse((part) => { if (part.isMesh) part.geometry.dispose(); });
    shown.delete(sight);
  }

  const nearby = [];
  return {
    update(x, z) {
      const time = uTime.value;
      for (const { material, speed } of curtains) material.map.offset.y = (time * 0.42 * speed) % 1;
      let built = false; // one a frame keeps driving smooth
      for (const sight of BUILT) {
        const distance = Math.hypot(sight.x - x, sight.z - z);
        const now = shown.get(sight);
        if (now) {
          if (distance > view.far + KEPT) hide(sight);
          for (const puff of now.puffs) {
            const { size, phase, y } = puff.userData;
            const breath = Math.sin(time * 0.9 + phase);
            puff.scale.setScalar(size * (1 + breath * 0.16));
            puff.position.y = y + breath * 0.8;
          }
        } else if (!built && distance < Math.min(view.far, 7000) && heightsReady(sight.x, sight.z, 100)) {
          show(sight);
          built = true;
        }
      }
    },
    near(x, z) {
      nearby.length = 0;
      for (const { boxes } of shown.values()) nearby.push(...boxes.near(x, z));
      return nearby;
    },
  };
}
