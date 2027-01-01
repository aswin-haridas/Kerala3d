import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { UNREFLECTED_LAYER } from '../render/batch.js';
import { nodes } from '../render/nodes.js';
import { geo, heightAt } from '../world/mapData.js';

const REFLECT_RANGE = 900;
const REFLECT_MAP_VIEW_Y = 120;
const FRAMES_PER_PICTURE = 2;

function polygonArea(polygon) {
  let area = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    area += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
  }
  return Math.abs(area) * 0.5;
}

function distanceSqToPolygonEdge(px, pz, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0];
    const az = poly[j][1];
    const abx = poly[i][0] - ax;
    const abz = poly[i][1] - az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
    const dx = px - (ax + abx * t);
    const dz = pz - (az + abz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < best) best = dSq;
  }
  return best;
}

function createSightTest() {
  let query = null;
  let counting = false;
  let waiting = false;
  let seen = true;
  return {
    wasSeen(renderer) {
      const gl = renderer.getContext();
      if (waiting && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        seen = gl.getQueryParameter(query, gl.QUERY_RESULT) > 0;
        waiting = false;
      }
      return seen;
    },
    begin(renderer) {
      if (waiting) return;
      const gl = renderer.getContext();
      query ??= gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, query);
      counting = true;
    },
    end(renderer) {
      if (!counting) return;
      const gl = renderer.getContext();
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      counting = false;
      waiting = true;
    },
  };
}

function placeMirror(mirror, waterY) {
  mirror.name = 'periyar-reflector';
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = waterY;
  mirror.castShadow = false;
  mirror.receiveShadow = false;
  return mirror;
}

/** Draws what the river mirrors, whenever the river is in view. */
export function createRiverMirror(scene, animatables, uTime) {
  if (!geo.water?.length) return null;
  let mainRiver = null;
  let maxArea = 0;
  for (const poly of geo.water) {
    if (poly.length < 3) continue;
    const area = polygonArea(poly);
    if (area > maxArea) {
      maxArea = area;
      mainRiver = poly;
    }
  }
  if (!mainRiver) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const heights = mainRiver.map(([x, z]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    return heightAt(x, z);
  }).sort((a, b) => a - b);
  const mid = heights.length >> 1;
  const medianY = heights.length % 2 === 1 ? heights[mid] : (heights[mid - 1] + heights[mid]) * 0.5;
  const waterY = medianY + 0.12;

  const cameraWorldPos = new THREE.Vector3();
  const rangeSq = REFLECT_RANGE * REFLECT_RANGE;
  const banks = mainRiver.flatMap(([x, z], i) => {
    const [nx, nz] = mainRiver[(i + 1) % mainRiver.length];
    const steps = Math.ceil(Math.hypot(nx - x, nz - z) / 60);
    return Array.from({ length: steps }, (_, s) => new THREE.Vector3(x + ((nx - x) * s) / steps, waterY, z + ((nz - z) * s) / steps));
  });
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const reach = new THREE.Sphere(new THREE.Vector3(), 60);
  const inSight = (camera) => {
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return banks.some((point) => {
      if (point.distanceToSquared(cameraWorldPos) > rangeSq) return false;
      reach.center.copy(point);
      return frustum.intersectsSphere(reach);
    });
  };

  const isInReach = (camera) => {
    cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    const { x, y, z } = cameraWorldPos;
    if (y > REFLECT_MAP_VIEW_Y || y < waterY + 0.05) return false;
    if (x < minX - REFLECT_RANGE || x > maxX + REFLECT_RANGE || z < minZ - REFLECT_RANGE || z > maxZ + REFLECT_RANGE) return false;
    return distanceSqToPolygonEdge(x, z, mainRiver) <= rangeSq && inSight(camera);
  };

  if (nodes) {
    const shape = new THREE.Shape(mainRiver.map(([x, z]) => new THREE.Vector2(x, -z)));
    scene.add(placeMirror(nodes.riverMirror(new THREE.ShapeGeometry(shape), {
      time: uTime, range: REFLECT_RANGE, highest: REFLECT_MAP_VIEW_Y, isInReach, hiddenLayer: UNREFLECTED_LAYER, whileReflecting: (draw) => animatables.forReflection(draw),
    }), waterY));
    return null;
  }

  const plane = placeMirror(new Reflector(new THREE.BufferGeometry(), { textureWidth: 512, textureHeight: 256, clipBias: 0.003, multisample: 0 }), waterY);
  plane.updateMatrixWorld();
  const mirrorCameraFor = plane.getReflectionCamera;
  plane.getReflectionCamera = function (camera) {
    const mirrorCamera = mirrorCameraFor.call(this, camera);
    mirrorCamera.layers.disable(UNREFLECTED_LAYER);
    return mirrorCamera;
  };
  const drawPicture = plane.onBeforeRender.bind(plane);
  const { tDiffuse, textureMatrix } = plane.material.uniforms;
  const shown = new THREE.Vector2(0, waterY);
  const sight = createSightTest();
  let drawing = false;
  let strength = 0;
  let frame = 0;

  return {
    uniforms: { uMirror: tDiffuse, uMirrorMatrix: textureMatrix, uMirrorOn: { value: shown } },
    isMainRiver: (polygon) => polygon === mainRiver,
    /** river has to be drawn before the other water, which shares the picture. water is everything to leave out of it. */
    watch(river, water) {
      river.onBeforeRender = (renderer, sceneHere, camera) => {
        shown.x = 0;
        if (drawing || camera.isPerspectiveCamera !== true || camera.userData.skipsReflections) return;
        const isSeen = sight.wasSeen(renderer);
        if (!isSeen || !isInReach(camera)) {
          strength = 0;
          sight.begin(renderer);
          return;
        }
        if (strength === 0) frame = 0;
        if (frame++ % FRAMES_PER_PICTURE === 0) {
          const left = water.filter((mesh) => mesh.visible);
          const { autoUpdate } = renderer.shadowMap;
          drawing = true;
          for (const mesh of left) mesh.visible = false;
          try {
            animatables.forReflection(() => drawPicture(renderer, sceneHere, camera));
          } finally {
            for (const mesh of left) mesh.visible = true;
            renderer.shadowMap.autoUpdate = autoUpdate;
            drawing = false;
          }
        }
        sight.begin(renderer);
        strength = Math.min(1, strength + 0.1);
        shown.x = strength * (1 - THREE.MathUtils.smoothstep(camera.position.y, 92, REFLECT_MAP_VIEW_Y));
      };
      river.onAfterRender = (renderer) => sight.end(renderer);
    },
  };
}
