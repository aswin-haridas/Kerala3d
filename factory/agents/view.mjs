import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const { createServer } = await import(`${process.cwd()}/node_modules/vite/dist/node/index.js`);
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
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.88 }));
    mesh.castShadow = mesh.receiveShadow = true;
    const { center, radius } = geometry.boundingSphere;
    const ground = new T.Mesh(new T.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: 0x819765 }));
    ground.receiveShadow = true;
    const sun = new T.DirectionalLight(0xffffff, 2);
    sun.position.set(radius, radius * 1.6, radius * 1.2);
    Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, far: radius * 5 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.castShadow = true;
    sun.shadow.normalBias = 0.6;
    const scene = new T.Scene();
    scene.background = new T.Color(0xb7d7e1);
    scene.add(mesh, ground, sun, new T.HemisphereLight(0xffffff, 0xffead3, 1.6));
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.setSize(800, 500);
    document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    const camera = new T.PerspectiveCamera(50, 1.6, 0.1, 4000);
    const { array } = geometry.attributes.position;
    let top = 0;
    for (let i = 0; i < array.length; i += 3) if (array[i + 1] > array[top + 1]) top = i;
    const [topX, topY, topZ] = array.slice(top, top + 3);
    const inward = Math.atan2(center.x - topX, center.z - topZ);
    const away = topY * 2.5 + 12;
    const views = {
      front: [center.x + Math.sin(0.5) * radius * 1.5, radius * 0.45, center.z + Math.cos(0.5) * radius * 1.5, center.x, 0, center.z],
      above: [center.x, radius * 2, center.z + radius * 0.4, center.x, 0, center.z],
      tallest: [topX + Math.sin(inward) * away, 4, topZ + Math.cos(inward) * away, topX, topY * 0.45, topZ],
      ground: [topX + Math.sin(inward + 1.2) * away * 2.5, topY * 1.6, topZ + Math.cos(inward + 1.2) * away * 2.5, topX, topY * 0.3, topZ],
    };
    window.look = (name) => {
      const [x, y, z, ...target] = views[name];
      camera.position.set(x, y, z);
      camera.lookAt(...target);
      renderer.render(scene, camera);
    };
    return { triangles: geometry.attributes.position.count / 3 };
  }, id);
  for (const name of ['front', 'above', 'tallest', 'ground']) {
    await page.evaluate((view) => window.look(view), name);
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  console.log(JSON.stringify(info));
} finally {
  await browser?.close();
  await server.close();
}
