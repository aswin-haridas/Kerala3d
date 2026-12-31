import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import { closestOnLine } from '../geometry/polyline.js';
import { view } from '../render/viewDistance.js';
import { createWaterMaterial } from '../zones/water.js';
import { buildDam } from './build.js';
import { DAMS, LAKES } from './dams.js';

const KEPT = 1500; // metres past the view before a dam or lake is let go
const OVERLAP = 14; // metres the water runs on under its banks, so that no edge shows
const AT_DAM = 70;

/** Moves a shoreline outwards, but not where a dam holds it. */
export function widen(ring, metres, crests) {
  const turns = ring.reduce((sum, [x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return sum + x * v - u * z;
  }, 0);
  return ring.map(([x, z], i) => {
    if (crests.some((crest) => closestOnLine(x, z, crest).distance < AT_DAM)) return [x, z];
    const [[ax, az], [bx, bz]] = [ring.at(i - 1), ring[(i + 1) % ring.length]];
    const size = (Math.hypot(bx - ax, bz - az) || 1) * Math.sign(turns);
    return [x + ((bz - az) * metres) / size, z - ((bx - ax) * metres) / size];
  });
}

export function lakeGeometry({ shores, islands, box }, crests) {
  const vectors = (ring, metres) => widen(ring, metres, crests).map(([x, z]) => new THREE.Vector2(x - box[0], -(z - box[2])));
  const shapes = shores.map((ring) => new THREE.Shape(vectors(ring, OVERLAP)));
  for (const island of islands) {
    const [x, z] = island[0];
    const home = shapes.findIndex((_, i) => insideRing(x, z, shores[i]));
    if (home >= 0) shapes[home].holes.push(new THREE.Path(vectors(island, -OVERLAP)));
  }
  return new THREE.ShapeGeometry(shapes, 1).rotateX(-Math.PI / 2);
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

const PIXELS = 512;
/** A picture made of soft blotches around white, for the colours of a dam to show through. */
function paint(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const context = canvas.getContext('2d');
  context.fillStyle = '#f2f2f2';
  context.fillRect(0, 0, PIXELS, PIXELS);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Everything is drawn again past the edges, so that the picture repeats without a seam.
  const repeat = (x, y, mark) => {
    for (const dx of [-PIXELS, 0, PIXELS]) for (const dy of [-PIXELS, 0, PIXELS]) mark(x + dx, y + dy);
  };
  const blot = (size, light, strength) => repeat(random() * PIXELS, random() * PIXELS, (x, y) => {
    const glow = context.createRadialGradient(x, y, 0, x, y, size);
    glow.addColorStop(0, `rgba(${light}, ${strength})`);
    glow.addColorStop(1, `rgba(${light}, 0)`);
    context.fillStyle = glow;
    context.fillRect(x - size, y - size, size * 2, size * 2);
  });
  draw(context, random, repeat, blot);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Concrete as it was poured: a line for every lift, a joint for every block, and streaks where rain runs. */
const concrete = () => paint((context, random, repeat, blot) => {
  for (let i = 0; i < 46; i++) blot(30 + random() * 90, random() < 0.5 ? '255, 255, 255' : '120, 116, 104', 0.1);
  for (let i = 0; i < 70; i++) {
    const [wide, tall, dark] = [2 + random() * 9, 60 + random() * 200, 0.02 + random() * 0.06];
    repeat(random() * PIXELS, random() * PIXELS, (x, y) => {
      const streak = context.createLinearGradient(0, y, 0, y + tall);
      streak.addColorStop(0, `rgba(58, 56, 48, ${dark})`);
      streak.addColorStop(1, 'rgba(58, 56, 48, 0)');
      context.fillStyle = streak;
      context.fillRect(x, y, wide, tall);
    });
  }
  context.fillStyle = 'rgba(50, 48, 42, 0.26)';
  for (let y = 0; y < PIXELS; y += PIXELS / 16) context.fillRect(0, y, PIXELS, 1.5);
  context.fillStyle = 'rgba(50, 48, 42, 0.4)';
  for (const x of [0, PIXELS / 2]) context.fillRect(x, 0, 2, PIXELS);
});
/** Grass and rubble on an earth dam. */
export const grain = () => paint((context, random, repeat, blot) => {
  for (let i = 0; i < 900; i++) blot(3 + random() * 8, random() < 0.5 ? '255, 255, 235' : '60, 58, 30', 0.3);
  for (let i = 0; i < 40; i++) blot(40 + random() * 60, random() < 0.5 ? '240, 230, 190' : '70, 80, 40', 0.2);
});

/** Shows the dams and their lakes that are in view. */
export function createDams(scene, uTime) {
  const water = createWaterMaterial(uTime);
  const surface = (map) => new THREE.MeshStandardMaterial({ map, vertexColors: true, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  const looks = { concrete: surface(concrete()), earth: surface(grain()) };
  const lakes = new Map();
  const dams = new Map();

  function add(meshes, x, y, z) {
    for (const mesh of meshes) {
      mesh.position.set(x, y, z);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    return meshes;
  }
  function showLake(lake, i) {
    const crests = DAMS.filter((dam) => dam.lake === i).map(({ crest }) => crest);
    return { meshes: add([new THREE.Mesh(lakeGeometry(lake, crests), water)], lake.box[0], lake.level, lake.box[2]) };
  }
  function showDam(dam) {
    const { geometries, colliders, middle } = buildDam(dam);
    const meshes = Object.entries(geometries).map(([name, geometry]) => new THREE.Mesh(geometry, looks[name]));
    meshes.forEach((mesh) => { mesh.castShadow = true; });
    const boxes = createColliders();
    colliders.forEach((box) => boxes.add({ ...box, x: box.x + middle.x, z: box.z + middle.z }));
    return { meshes: add(meshes, middle.x, dam.top, middle.z), boxes };
  }
  function drop(shown, item) {
    for (const mesh of shown.get(item).meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    shown.delete(item);
  }

  const nearby = [];
  return {
    update(x, z) {
      let built = false; // one a frame keeps driving smooth
      const refresh = (shown, item, distance, build, i) => {
        if (shown.has(item)) {
          if (distance > view.far + KEPT) drop(shown, item);
        } else if (!built && distance < view.far) {
          shown.set(item, build(item, i));
          built = true;
        }
      };
      DAMS.forEach((dam) => refresh(dams, dam, Math.hypot(dam.crest[0][0] - x, dam.crest[0][1] - z), showDam));
      LAKES.forEach((lake, i) => {
        const [x0, x1, z0, z1] = lake.box;
        refresh(lakes, lake, Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(z0 - z, z - z1, 0)), showLake, i);
      });
    },
    near(x, z) {
      nearby.length = 0;
      for (const { boxes } of dams.values()) nearby.push(...boxes.near(x, z));
      return nearby;
    },
  };
}
