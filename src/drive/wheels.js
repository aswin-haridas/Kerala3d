import * as THREE from 'three';

const isWheel = (name) => /wheel|tyre|tire/i.test(name) && !/steering|decal/i.test(name);

// Models disagree on wheel origins and axes, so each wheel gets a pivot at its own centre, aligned with the car.
// Call before `car` is added to the scene, while its axes match the world's.
export function pivotWheels(car) {
  car.updateMatrixWorld(true);
  const wheels = [];
  car.traverse((child) => {
    if (isWheel(child.name || '') && (child.isMesh || child.isGroup || child.userData.wheel)) wheels.push(child);
  });
  // Children first: the Eeco's front wheels are parented to its rear pair and must not count towards its centre.
  return wheels.reverse().map((wheel) => {
    const pivot = new THREE.Group();
    new THREE.Box3().setFromObject(wheel).getCenter(pivot.position);
    car.add(pivot);
    pivot.attach(wheel);
    return pivot;
  });
}
