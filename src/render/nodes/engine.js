import { WebGPURenderer } from 'three/webgpu';
import { dot, max, uniform, vec3, vec4 } from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { SkyLitLambert } from './surface.js';

const GLARE_START = 0.28;
const GLARE_ROOM = 0.5;

export async function createRenderer(canvas) {
  const forceWebGL = new URLSearchParams(location.search).get('backend') === 'webgl';
  const renderer = new WebGPURenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', forceWebGL });
  renderer.library.materialNodes.set('MeshLambertMaterial', SkyLitLambert);
  await renderer.init();
  document.documentElement.dataset.renderer = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGPURenderer on WebGL 2';
  return renderer;
}

export class Sky extends SkyMesh {
  constructor() {
    super();
    const { turbidity, rayleigh, mieCoefficient, mieDirectionalG, sunPosition } = this;
    this.cloudSpeed.value = 0;
    this.material.uniforms = { turbidity, rayleigh, mieCoefficient, mieDirectionalG, sunPosition };
  }
}

export function softenSkyGlare(material) {
  const exposure = uniform(1);
  const sky = material.colorNode.rgb.toVar();
  const light = dot(sky, vec3(0.2126, 0.7152, 0.0722)).mul(exposure).toVar();
  const over = max(light.sub(GLARE_START), 0).toVar();
  const softened = light.sub(over).add(over.mul(GLARE_ROOM).div(over.add(GLARE_ROOM)));
  material.uniforms.uExposure = exposure;
  material.colorNode = vec4(sky.mul(softened).div(max(light, 1e-4)), 1);
}
