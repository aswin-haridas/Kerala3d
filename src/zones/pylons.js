import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { geo, heightAt } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { frames } from '../geometry/polyline.js';

const HEIGHT = 30;
const ARMS = [[20, 4.6], [24, 4], [28, 3.4]];
const INSULATOR = 1.6;
const SAG = 7;
const STEPS = 14;
const LEVELS = [0, 5, 9.5, 13.5, 17, 20, 24, 28];
const halfWidthAt = (y) => 0.6 + 2.6 * Math.max(0, 1 - y / 20);

function bar(from, to, thickness) {
  const [a, b] = [from, to].map((p) => new THREE.Vector3(...p));
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return new THREE.BoxGeometry(thickness, a.distanceTo(b), thickness)
    .applyQuaternion(turn).translate(...a.add(b).multiplyScalar(0.5));
}

function towerGeometry() {
  const corners = (y) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [i * halfWidthAt(y), y, k * halfWidthAt(y)]);
  const lattice = LEVELS.slice(1).flatMap((y, i) => {
    const [low, high] = [corners(LEVELS[i]), corners(y)];
    return low.flatMap((corner, side) => {
      const next = (side + 1) % 4;
      return [bar(corner, high[side], 0.2), bar(corner, high[next], 0.09), bar(low[next], high[side], 0.09), bar(high[side], high[next], 0.09)];
    });
  });
  const peak = corners(28).map((corner) => bar(corner, [0, HEIGHT, 0], 0.12));
  const arms = ARMS.flatMap(([y, reach]) => [-1, 1].flatMap((side) => {
    const tip = [side * reach, y, 0];
    const roots = [-0.6, 0.6].flatMap((z) => [[side * 0.6, y, z], [side * 0.6, y + 1.3, z]]);
    return [...roots.map((root) => bar(root, tip, 0.11)), bar(tip, [side * reach, y - INSULATOR, 0], 0.16)];
  }));
  return mergeGeometries([...lattice, ...peak, ...arms]);
}

function cablesBetween(from, to) {
  return ARMS.flatMap(([y, reach]) => [-reach, reach].map((across) => [y - INSULATOR, across])).concat([[HEIGHT, 0]]).flatMap(([y, across]) => {
    const [[ax, az], [bx, bz]] = [from, to].map((tower) => localFrame(tower.x, tower.z, tower.yaw)(across, 0));
    const point = (t) => [ax + (bx - ax) * t, from.ground + (to.ground - from.ground) * t + y - Math.sin(t * Math.PI) * SAG, az + (bz - az) * t];
    return Array.from({ length: STEPS }, (_, i) => [...point(i / STEPS), ...point((i + 1) / STEPS)]).flat();
  });
}

export function buildPylons(scene, { materials, colliders }) {
  const towers = frames(geo.pylons).map(({ x, z, yaw }) => ({ x, z, yaw, ground: heightAt(x, z) }));
  const mesh = new THREE.InstancedMesh(towerGeometry(), materials.metal, towers.length);
  const placed = new THREE.Object3D();
  towers.forEach(({ x, z, yaw, ground }, i) => {
    placed.position.set(x, ground - 0.3, z);
    placed.rotation.y = yaw;
    placed.updateMatrix();
    mesh.setMatrixAt(i, placed.matrix);
    mesh.setColorAt(i, new THREE.Color(0x9aa2a6));
    const legs = localFrame(x, z, yaw);
    [-3.2, 3.2].forEach((across) => [-3.2, 3.2].forEach((along) => {
      const [px, pz] = legs(across, along);
      colliders.add({ x: px, z: pz, hw: 0.25, hd: 0.25 });
    }));
  });
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  const cables = new THREE.BufferGeometry();
  cables.setAttribute('position', new THREE.Float32BufferAttribute(towers.slice(1).flatMap((tower, i) => cablesBetween(towers[i], tower)), 3));
  scene.add(mesh, new THREE.LineSegments(cables, new THREE.LineBasicMaterial({ color: 0x2b2e31 })));
}
