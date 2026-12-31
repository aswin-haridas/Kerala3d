import { Frustum, Matrix4, Sphere, Vector3 } from 'three';

const DEEPEST = 40; // metres below the light's target that a shadow may still land on

/** Draws only the casters whose shadow can fall inside the camera's view. The picture stays the same. */
export function castOnlySeenShadows(light, camera) {
  const { shadow } = light;
  const lit = shadow.getFrustum();
  const seen = new Frustum();
  const seenBox = new Matrix4();
  const away = new Vector3();
  const landing = new Sphere();
  const inLight = lit.intersectsSphere.bind(lit);
  lit.intersectsSphere = (sphere) => {
    if (!inLight(sphere)) return false;
    const drop = sphere.center.y + sphere.radius - (light.target.position.y - DEEPEST);
    const reach = Math.min(shadow.camera.far, Math.max(0, drop) / Math.max(-away.y, 1e-3)) + sphere.radius;
    landing.copy(sphere).center.addScaledVector(away, reach);
    // A plane that has both ends of the shadow behind it has all of it behind it.
    return seen.planes.every((plane) => Math.max(plane.distanceToPoint(sphere.center), plane.distanceToPoint(landing.center)) >= -sphere.radius);
  };
  shadow.getFrustum = () => {
    seen.setFromProjectionMatrix(seenBox.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    away.copy(light.target.position).sub(light.position).normalize();
    return lit;
  };
}
