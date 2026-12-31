import * as THREE from 'three';

const isWheel = (name) => /wheel|tyre|tire/i.test(name) && !/steering|decal/i.test(name);

// Models disagree on wheel origins and axes, so each wheel gets a pivot at its own centre, aligned with the car.
// Call before `car` is added to the scene, while its axes match the world's.
export function pivotWheels(car) {
  car.updateMatrixWorld(true);
  const wheels = [];
  car.traverse((child) => {
    if (isWheel(child.name || '') && (child.isMesh || child.children.length || child.userData.wheel)) wheels.push(child);
  });
  // Children first: the Eeco's front wheels are parented to its rear pair and must not count towards its centre.
  return wheels.reverse().map((wheel) => {
    const pivot = new THREE.Group();
    new THREE.Box3().setFromObject(wheel).getCenter(pivot.position);
    car.add(pivot);
    pivot.attach(wheel);
    pivot.userData.radius = tyreRadius(pivot);
    return pivot;
  });
}

// Measures drawn corners only: the left and right wheels of a split pair share one list of vertices.
export function tyreRadius(wheel) {
  wheel.updateWorldMatrix(true, true);
  const centre = wheel.getWorldPosition(new THREE.Vector3());
  const point = new THREE.Vector3();
  let radius = 0;
  wheel.traverse(({ isMesh, geometry, matrixWorld }) => {
    if (!isMesh) return;
    const { index, attributes: { position } } = geometry;
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrixWorld).sub(centre);
      radius = Math.max(radius, Math.hypot(point.y, point.z));
    }
  });
  return radius;
}

// The export packs multiple wheels into some meshes. Keep each triangle and its
// original vertex attributes together while assigning it to its own wheel.
export function separateWheelMesh(mesh, axis, split, negative, positive) {
  const source = mesh.geometry;
  const position = source.attributes.position;
  const point = new THREE.Vector3();
  const indices = [[], []];
  const bounds = [new THREE.Box3(), new THREE.Box3()];
  const index = source.index;
  const vertexAt = (i) => index ? index.getX(i) : i;
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = vertexAt(i);
    const b = vertexAt(i + 1);
    const c = vertexAt(i + 2);
    const midpoint = (position.getComponent(a, axis) + position.getComponent(b, axis) + position.getComponent(c, axis)) / 3;
    const side = midpoint < split ? 0 : 1;
    indices[side].push(a, b, c);
    for (const vertex of [a, b, c]) bounds[side].expandByPoint(point.fromBufferAttribute(position, vertex));
  }
  [negative, positive].forEach((parent, side) => {
    if (!indices[side].length) return;
    const part = mesh.clone(false);
    part.geometry = new THREE.BufferGeometry();
    Object.entries(source.attributes).forEach(([name, attribute]) => part.geometry.setAttribute(name, attribute));
    part.geometry.setIndex(indices[side]);
    part.geometry.boundingBox = bounds[side];
    part.geometry.boundingSphere = bounds[side].getBoundingSphere(new THREE.Sphere());
    parent.add(part);
  });
  mesh.removeFromParent();
}

export function separateCarWheels(root) {
  for (const corner of ['fl', 'rl']) {
    const pair = root.getObjectByName(`wheel_${corner}`);
    if (!pair || root.getObjectByName(`wheel_${corner[0]}r`)) continue;
    const right = new THREE.Group();
    right.name = `wheel_${corner[0]}r`;
    right.position.copy(pair.position);
    right.quaternion.copy(pair.quaternion);
    right.scale.copy(pair.scale);
    pair.parent.add(right);
    for (const mesh of [...pair.children]) separateWheelMesh(mesh, 0, 0, right, pair);
  }
}


export function mountSteering(car, { at, tilt }) {
  const column = new THREE.Group();
  const turning = new THREE.Group();
  column.position.fromArray(at);
  column.rotation.x = tilt;
  column.add(turning);
  car.add(column);
  car.updateMatrixWorld(true);
  car.traverse((child) => { if (child.isMesh && /steering/i.test(child.name)) turning.userData.wheel = child; });
  turning.attach(turning.userData.wheel);
  return turning;
}

// Apply steering before the wheel's local axle rotation so steering keeps its
// direction throughout a full revolution. A motorcycle's raked fork also tilts
// the front wheel sideways as the bars turn. `spinning` is the part that rolls when
// something beside it, such as a brake caliper, only steers.
export function poseRoadWheel(wheel, travel, steer, radius, rake = 0) {
  const turn = wheel.position.z > 0 ? steer : 0;
  const spinning = wheel.userData.spinning ?? wheel;
  const angle = spinning.rotation.x + travel / radius;
  wheel.rotation.set(0, turn, -turn * rake, 'YZX');
  spinning.rotation.x = angle;
}
