import { Frustum, Matrix4, Vector3 } from 'three';

const DEEPEST = 40; // metres below the light's target that a shadow may still land on

/** Draws only the casters whose shadow can fall inside the camera's view. The picture stays the same. */
export function castOnlySeenShadows(light, camera) {
  const { shadow } = light;
  const lit = shadow.getFrustum();
  const seen = new Frustum();
  const seenBox = new Matrix4();
  const away = new Vector3();
  const landingCenter = new Vector3();
  const { planes } = seen;
  let floorY = 0;
  let maxFar = 0;
  let invDown = 1;
  const inLight = lit.intersectsSphere.bind(lit);
  lit.intersectsSphere = (sphere) => {
    if (!inLight(sphere)) return false;
    const { center, radius } = sphere;
    const drop = center.y + radius - floorY;
    const reach = Math.min(maxFar, drop > 0 ? drop * invDown : 0) + radius;
    landingCenter.copy(center).addScaledVector(away, reach);
    const limit = -radius;
    // A plane that has both ends of the shadow behind it has all of it behind it.
    for (let i = 0; i < planes.length; i++) {
      const plane = planes[i];
      if (plane.distanceToPoint(center) < limit && plane.distanceToPoint(landingCenter) < limit) return false;
    }
    return true;
  };
  shadow.getFrustum = () => {
    seen.setFromProjectionMatrix(seenBox.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    away.copy(light.target.position).sub(light.position).normalize();
    floorY = light.target.position.y - DEEPEST;
    maxFar = shadow.camera.far;
    invDown = 1 / Math.max(-away.y, 1e-3);
    return lit;
  };
}
