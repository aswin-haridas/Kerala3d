import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const [out, id] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const executablePath = process.env.CHROME ?? readdirSync('/opt/browsers')
  .map((name) => `/opt/browsers/${name}/chrome-headless-shell-linux-arm64/chrome-headless-shell`)
  .find(existsSync);
const server = await createServer({ root: process.cwd(), cacheDir: '/tmp/vite-view', server: { host: '127.0.0.1', port: 5198, open: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  await page.goto(`${server.resolvedUrls.local[0]}src/attractions/sites.json`);
  const info = await page.evaluate(async (place) => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { loadPlace } = await import('/src/attractions/attractions.js');
    const { geometry } = await loadPlace(place);
    const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    const { center, radius } = geometry.boundingSphere;
    const ground = new T.Mesh(new T.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: 0x819765 }));
    ground.receiveShadow = true;
    const sun = new T.DirectionalLight(0xffffff, 2);
    sun.position.set(radius, radius * 1.6, radius * 1.2);
    Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, far: radius * 5 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.castShadow = true;
    const scene = new T.Scene();
    scene.background = new T.Color(0xb7d7e1);
    scene.add(mesh, ground, sun, new T.HemisphereLight(0xffffff, 0xffead3, 1.6));
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.setSize(800, 500);
    document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    const camera = new T.PerspectiveCamera(50, 1.6, 0.1, 4000);
    window.look = (turn, tilt, distance) => {
      camera.position.set(center.x + Math.sin(turn) * radius * distance, Math.max(3, radius * tilt), center.z + Math.cos(turn) * radius * distance);
      camera.lookAt(center.x, center.y * 0.8, center.z);
      renderer.render(scene, camera);
    };
    return { triangles: geometry.attributes.position.count / 3 };
  }, id);
  for (const [name, ...view] of [['front', 0.5, 0.45, 1.5], ['back', 3.6, 0.45, 1.5], ['above', 0.2, 1.7, 0.9]]) {
    await page.evaluate((angles) => window.look(...angles), view);
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  console.log(JSON.stringify(info));
} finally {
  await browser?.close();
  await server.close();
}
