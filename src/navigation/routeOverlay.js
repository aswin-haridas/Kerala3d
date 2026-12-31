// One screen-width ribbon per segment. Only the camera matrix changes when panning.
const shader = `
@group(0) @binding(0) var<storage, read> points: array<vec4f>;
struct View { projection: mat4x4f, viewport: vec2f }
@group(0) @binding(1) var<uniform> view: View;

@vertex fn vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32)
    -> @builtin(position) vec4f {
  let a = view.projection * points[i];
  let b = view.projection * points[i + 1];
  let delta = (b.xy / b.w - a.xy / a.w) * view.viewport;
  let dir = delta / max(length(delta), 0.001);
  let normal = vec2f(-dir.y, dir.x);
  let end = v >= 2u;
  let p = select(a, b, end);
  let offset = normal * select(-3., 3., v % 2u == 1u) + dir * select(-2., 2., end);
  return vec4f(p.xy / p.w + offset / view.viewport, 0., 1.);
}
@fragment fn fragment() -> @location(0) vec4f { return vec4f(0.463, 0.710, 0.788, 1.); }
`;

export async function createRouteOverlay(canvas, onLost) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return;
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) return;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });
  const module = device.createShaderModule({ code: shader });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module, entryPoint: 'vertex' },
    fragment: { module, entryPoint: 'fragment', targets: [{ format }] },
    primitive: { topology: 'triangle-strip' },
  });
  const view = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const uniforms = new Float32Array(20);
  const lastUniforms = new Float32Array(20);
  let hasUniforms = false;
  let buffer;
  let bindings;
  let previous;
  device.lost.then(info => { console.warn("Route GPU device lost", info.message); onLost(); });
  return (points, matrix) => {
    if (previous !== points) {
      previous = points;
      buffer?.destroy();
      buffer = device.createBuffer({ size: points.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(buffer, 0, points);
      bindings = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: view } },
      ] });
    }
    const elems = matrix.elements;
    let dirty = !hasUniforms;
    for (let i = 0; i < 16; i++) {
      const v = elems[i];
      uniforms[i] = v;
      if (v !== lastUniforms[i]) {
        lastUniforms[i] = v;
        dirty = true;
      }
    }
    const w = canvas.width;
    const h = canvas.height;
    if (w !== lastUniforms[16] || h !== lastUniforms[17]) {
      uniforms[16] = lastUniforms[16] = w;
      uniforms[17] = lastUniforms[17] = h;
      dirty = true;
    }
    if (dirty) {
      hasUniforms = true;
      device.queue.writeBuffer(view, 0, uniforms);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({ colorAttachments: [{
      view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0],
    }] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindings);
    pass.draw(4, points.length / 4 - 1);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
}
