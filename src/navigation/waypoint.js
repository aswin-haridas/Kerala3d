import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, LANDMARKS, TURN_POINTS } from '../world/mapData.js';
import { starts } from '../world/kerala.js';
import { keepInRing } from './minimap.js';
import { offsetLine } from '../geometry/polyline.js';
import { LANES } from '../zones/roads.js';
import { createRouteOverlay } from './routeOverlay.js';

const key = 'kerala3d_waypoint';
const format = metres => metres >= 1000 ? (metres / 1000).toFixed(1) + ' km' : Math.round(metres) + ' m';

// Turn-by-turn directions only know the detailed Kochi and Aluva roads.
const hasDirections = ({ x, z }) => {
  const { x0, x1, z0, z1 } = geo.bounds;
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
};

const STATEWIDE = Object.entries(starts).map(([name, [x, z]]) => ({ id: name, name, x, z }));
export const DESTINATIONS = [...LANDMARKS, ...STATEWIDE];

export function createWaypoint(scene, camera, state, toast, travel, arrived) {
  const panel = document.querySelector('#navigation');
  const picker = panel.querySelector('select');
  const go = panel.querySelector('#fast-travel');
  const clear = panel.querySelector('#clear-waypoint');
  const label = panel.querySelector('output');
  const pin = document.querySelector('#waypoint-pin');
  const gpu = document.querySelector('#route-gpu');
  const overlay = document.querySelector('#route-map');
  const ctx = overlay.getContext('2d');
  const projection = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.4, 10).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x08cbff, toneMapped: false }), 100);
  dots.count = 0;
  dots.frustumCulled = false;
  scene.add(dots);

  let target;
  let worker;
  let revision = 0;
  let route = [];
  let vertices;
  let last;
  let drawGPU;
  let distance;
  let metresLeft;
  let pending = false;
  for (const place of DESTINATIONS) picker.add(new Option(place.name, place.id));

  function updatePath(path) {
    route = path;
    vertices = new Float32Array(path.length * 4);
    dots.count = 0;
    const transform = new THREE.Matrix4();
    path.forEach(([x, z, y], i) => {
      const level = heightAt(x, z) + y + 0.18;
      vertices.set([x, 0, z, 1], i * 4);
      if (i % 3 === 0 && dots.count < dots.instanceMatrix.count) {
        dots.setMatrixAt(dots.count++, transform.makeTranslation(x, level, z));
      }
    });
    dots.instanceMatrix.needsUpdate = true;
  }

  function start() {
    createRouteOverlay(gpu, () => { drawGPU = null; })
      .then(draw => { drawGPU = draw; }).catch(() => { drawGPU = null; });
    worker = new Worker(new URL('./navigation.worker.js', import.meta.url), { type: 'module' });
    function fail() {
      worker.terminate();
      worker = null;
      pending = false;
      distance = Infinity;
      updatePath([]);
    }
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.failed) return fail();
      if (data.revision !== revision) return;
      pending = false;
      distance = data.distance;
      updatePath(data.path);
    };
    const lines = LANES.map(({ points }) => ({ points }));
    for (const side of [-1, 1]) {
      lines.push({ side, points: offsetLine(HIGHWAY.centre, side * HIGHWAY.carriagewayOffset) });
    }
    worker.postMessage({ lines, playable: geo.playable, openings: TURN_POINTS });
  }

  function request(origin, changed) {
    pending = true;
    last = origin;
    worker.postMessage({ revision, origin, target: changed ? [target.x, target.z] : undefined });
  }

  function set(place) {
    revision++;
    target = place;
    pending = false;
    distance = Infinity;
    metresLeft = undefined;
    updatePath([]);
    picker.value = place?.id ?? '';
    try {
      if (target) localStorage.setItem(key, JSON.stringify(target));
      else localStorage.removeItem(key);
    } catch {}
    if (!target || !hasDirections(target)) return;
    if (!worker) start();
    request([state.x, state.z], true);
  }

  picker.onchange = () => {
    if (picker.value) set(DESTINATIONS.find(p => p.id === picker.value));
    picker.blur();
  };
  clear.onclick = () => { set(null); clear.blur(); };
  go.onclick = async () => {
    go.blur();
    go.disabled = true;
    const place = target;
    if (await travel(place) && target === place) set(null);
    go.disabled = false;
  };
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.z)) set(saved);
  } catch {}

  function pick(px, py) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: px / innerWidth * 2 - 1, y: 1 - py / innerHeight * 2 }, camera);
    ray.ray.at(-ray.ray.origin.y / ray.ray.direction.y, point);
    const { x, z } = point;
    set({ x, z, name: 'Waypoint' });
  }

  function stroke(context, project, width) {
    context.beginPath();
    route.forEach(([x, z, y]) => context.lineTo(...project(x, z, y)));
    context.strokeStyle = '#76b5c9';
    context.lineJoin = 'round';
    context.lineWidth = width;
    context.stroke();
  }

  function minimap(context, mapX, mapZ, ground) {
    if (!target) return;
    const origin = [state.x, state.z, ground - heightAt(state.x, state.z)];
    if (worker && hasDirections(target) && !pending && Math.hypot(state.x - last[0], state.z - last[1]) > 5) request(origin, false);
    const direct = Math.hypot(state.x - target.x, state.z - target.z);
    const end = route.at(-1);
    const approach = end ? Math.hypot(end[0] - target.x, end[1] - target.z) : Infinity;
    if (!state.mapView && (direct < 12 || (distance < 10 && approach < 80 && direct < approach + 15))) {
      const place = target;
      toast('Arrived near ' + place.name);
      set(null);
      arrived(place);
      return;
    }
    const estimate = distance + approach + (route.length ? Math.hypot(state.x - route[0][0], state.z - route[0][1]) : 0);
    metresLeft = Number.isFinite(estimate) ? estimate : pending ? undefined : hasDirections(target) ? Infinity : direct;
    const detail = Number.isFinite(estimate) ? format(estimate) : pending ? 'Routing…' : format(direct) + ' direct';
    label.textContent = target.name + ' · ' + detail;
    stroke(context, (x, z) => [mapX(x), mapZ(z)], 10);
    context.beginPath();
    context.arc(...keepInRing(mapX(target.x), mapZ(target.z), context.canvas.width), 13, 0, Math.PI * 2);
    context.fillStyle = '#08caff';
    context.fill();
    context.strokeStyle = '#fff';
    context.lineWidth = 5;
    context.stroke();
  }

  function frame() {
    const map = state.mapView;
    panel.hidden = !map && !target;
    picker.hidden = !map;
    go.hidden = !map || !target;
    clear.hidden = !target;
    if (!target) label.textContent = 'Click a road to travel there or set a waypoint';
    dots.visible = !map && !!target;
    pin.hidden = !target || !map;
    const visible = map && route.length > 1;
    gpu.hidden = !visible || !drawGPU;
    overlay.hidden = !visible || !!drawGPU;
    if (!map || !target) return;
    const project = (x, z) => {
      point.set(x, 0, z).project(camera);
      return [(point.x + 1) * innerWidth / 2, (1 - point.y) * innerHeight / 2];
    };
    const [x, y] = project(target.x, target.z);
    pin.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%, -50%)';
    if (!visible) return;
    const canvas = drawGPU ? gpu : overlay;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    if (drawGPU) {
      drawGPU(vertices, projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    } else {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      stroke(ctx, project, 3);
    }
  }
  return { pick, minimap, frame, active: () => !!target, set, target: () => target ?? null, metresLeft: () => metresLeft };
}
