import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WALKABLE_CLEARANCE = 2.5;
const ROAD_MARGIN = 2.5;

function gable(width, height, depth) {
  const [w, d] = [width / 2, depth / 2];
  const [a, b, c, e] = [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]];
  const [left, right] = [[-w, height, 0], [w, height, 0]];
  const faces = [e, c, right, e, right, left, b, a, left, b, left, right, a, e, left, c, b, right];
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(faces.flat(), 3));
}

function distanceToRoad(x, z, [ax, az, bx, bz]) {
  const [dx, dz] = [bx - ax, bz - az];
  const share = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * share, z - az - dz * share);
}

function stretchesClearOf(roads, [ax, az], [bx, bz], thickness) {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
  const at = (step) => [ax + ((bx - ax) * step) / steps, az + ((bz - az) * step) / steps];
  const stretches = [];
  let from = null;
  for (let step = 0; step <= steps; step++) {
    const clear = step < steps && roads.every((road) => distanceToRoad(...at(step + 0.5), road) > road[4] / 2 + thickness + ROAD_MARGIN);
    if (clear) from ??= step;
    else if (from !== null) {
      stretches.push([at(from), at(step)]);
      from = null;
    }
  }
  return stretches;
}

export function createKit(roads = []) {
  const pieces = [];
  const colliders = [];

  function place(geometry, { x = 0, y = 0, z = 0, turn = 0, color = '#cccccc' }) {
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(piece.attributes)) if (name !== 'position') piece.deleteAttribute(name);
    piece.rotateY(turn).translate(x, y, z).computeVertexNormals();
    const tint = new THREE.Color(color);
    const count = piece.attributes.position.count;
    piece.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [tint.r, tint.g, tint.b]).flat(), 3));
    pieces.push(piece);
  }

  function block({ x = 0, y = 0, z = 0, turn = 0, solid = true }, hw, hd) {
    if (solid && y < WALKABLE_CLEARANCE) colliders.push({ x, z, hw, hd, r: turn });
  }

  const kit = {
    box(part) {
      const { width, height, depth } = part;
      place(new THREE.BoxGeometry(width, height, depth).translate(0, height / 2, 0), part);
      block(part, width / 2, depth / 2);
    },
    cylinder(part) {
      const { radius, topRadius = radius, height, sides = 16 } = part;
      place(new THREE.CylinderGeometry(topRadius, radius, height, sides).translate(0, height / 2, 0), part);
      block(part, radius * 0.9, radius * 0.9);
    },
    dome(part) {
      const { radius, height = radius, sides = 16 } = part;
      place(new THREE.SphereGeometry(radius, sides, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, height / radius, 1), part);
    },
    /** An egg shape, x y z being its middle. */
    ball(part) {
      place(new THREE.SphereGeometry(1, 12, 8).scale(part.width / 2, part.height / 2, part.depth / 2), part);
    },
    /** A round limb through points of [x, y, z, radius], deep being its thickness along z. */
    limb({ points, sides = 12, deep = 1, ...part }) {
      const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const steps = (points.length - 1) * 5;
      const tube = new THREE.TubeGeometry(curve, steps, 1, sides);
      const { position } = tube.attributes;
      for (let i = 0; i <= steps; i++) {
        const middle = curve.getPointAt(i / steps);
        const along = curve.getUtoTmapping(i / steps) * (points.length - 1);
        const from = Math.min(points.length - 2, Math.floor(along));
        const radius = THREE.MathUtils.lerp(points[from][3], points[from + 1][3], along - from);
        for (let k = i * (sides + 1); k < (i + 1) * (sides + 1); k++) {
          position.setXYZ(k, middle.x + (position.getX(k) - middle.x) * radius, middle.y + (position.getY(k) - middle.y) * radius, middle.z + (position.getZ(k) - middle.z) * radius * deep);
        }
      }
      place(tube, part);
    },
    gableRoof(part) {
      place(gable(part.width, part.height, part.depth), part);
    },
    hipRoof(part) {
      const { width, height, depth, top = 0 } = part;
      const roof = new THREE.CylinderGeometry(Math.max(top, 0.001) * Math.SQRT1_2, Math.SQRT1_2, height, 4, 1);
      place(roof.rotateY(Math.PI / 4).scale(width, 1, depth).translate(0, height / 2, 0), part);
    },
    wall({ points, height, thickness, avoid = [], ...part }) {
      const stretches = points.slice(1).flatMap((to, i) => stretchesClearOf([...roads, ...avoid], points[i], to, thickness));
      stretches.forEach(([[fromX, fromZ], [toX, toZ]]) => {
        kit.box({
          ...part, height, depth: thickness,
          x: (fromX + toX) / 2, z: (fromZ + toZ) / 2,
          width: Math.hypot(toX - fromX, toZ - fromZ) + thickness,
          turn: Math.atan2(fromZ - toZ, toX - fromX),
        });
      });
    },
    flat({ points, y = 0.05, ...part }) {
      const outline = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
      place(new THREE.ShapeGeometry(outline).rotateX(-Math.PI / 2), { ...part, y });
    },
    finish() {
      if (!pieces.length) throw new Error('The attraction has no parts');
      const geometry = mergeGeometries(pieces);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      return { geometry, colliders };
    },
  };
  return kit;
}
