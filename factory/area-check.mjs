import fs from 'node:fs';
import os from 'node:os';
import { chromium } from 'playwright-core';
import { createServer } from './map/node_modules/vite/dist/node/index.js';

const key = process.argv[2];
const { cell } = JSON.parse(fs.readFileSync('../areas.json')).find((area) => area.key === key);
const server = await createServer({ root: process.cwd(), server: { host: '127.0.0.1', port: 5196, open: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME ?? `${os.homedir()}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux-arm64/chrome-headless-shell`,
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  await page.goto(`${server.resolvedUrls.local[0]}kerala/styles.json`);
  const info = await page.evaluate(async ({ key, cell }) => {
    const { buildCell } = await import('/src/world/kerala.js');
    const { heightAt } = await import('/src/world/mapData.js');
    const T = await import('/node_modules/three/build/three.module.js');
    const read = async (name) => (await fetch(`/kerala/${name}.json`)).json();
    const [styles, fixes, pack] = await Promise.all([read('styles'), read('fixes'), fetch(`/kerala/${key}.bin`)]);
    const unzipped = new Response(pack.body.pipeThrough(new DecompressionStream('gzip')));
    const records = (await unzipped.json())[cell];
    const { mesh, roads, trees } = buildCell(records, { style: styles[key], remove: fixes.remove[cell], open: fixes.open[cell] });
    if (!mesh.geometry.attributes.position.array.every(Number.isFinite)) throw Error('Broken geometry');
    const first = records.map(([value, ring]) => (value < 0 ? [ring[0] / 10, ring[1] / 10] : null)).filter(Boolean);
    const crowd = ([x, z]) => first.filter(([u, v]) => Math.hypot(u - x, v - z) < 60).length;
    const views = roads.filter(([x, z, u, v]) => Math.hypot(u - x, v - z) > 15);
    const [x, z, u, v] = (views.length ? views : roads).map((road) => [road, crowd([road[2], road[3]])]).reduce((best, next) => (next[1] > best[1] ? next : best))[0];
    const length = Math.hypot(u - x, v - z);
    const at = (along, up) => {
      const [px, pz] = [x + ((u - x) * along) / length, z + ((v - z) * along) / length];
      return [px, heightAt(px, pz) + up, pz];
    };
    const scene = new T.Scene();
    scene.background = new T.Color(0xb7d7e1);
    const ground = new T.Mesh(new T.PlaneGeometry(3000, 3000), new T.MeshLambertMaterial({ color: 0x819765 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(x, at(0, -0.4)[1], z);
    const sun = new T.DirectionalLight(0xffffff, 2);
    sun.position.set(4, 8, 5);
    scene.add(mesh, ground, sun, new T.HemisphereLight(0xffffff, 0xffead3, 1.8));
    const camera = new T.PerspectiveCamera(60, 1.6, 0.1, 1500);
    camera.position.set(...at(-25, 14));
    camera.lookAt(...at(35, 2));
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(800, 500);
    document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    renderer.render(scene, camera);
    const { triangles } = renderer.info.render;
    if (triangles < 50 || renderer.getContext().isContextLost()) throw Error('Blank area view');
    return { cell, triangles, trees: trees?.count ?? 0 };
  }, { key, cell });
  console.log(info);
  await page.screenshot({ path: `../logs/area-${key}.png` });
} finally {
  await browser?.close();
  await server.close();
}
