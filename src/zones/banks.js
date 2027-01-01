import * as THREE from 'three';

const METRES = 3; // a pixel

/** Averages every pixel with its neighbours along one direction. */
function soften(source, width, height, step) {
  const result = new Uint8ClampedArray(source.length);
  const length = step === 1 ? width : height;
  for (let i = 0; i < source.length; i++) {
    const along = step === 1 ? i % width : Math.floor(i / width);
    result[i] = (source[along > 0 ? i - step : i] + source[i] + source[along < length - 1 ? i + step : i]) / 3;
  }
  return result;
}

/** From 0 on land through half at the water's edge to 255 away from it. */
export function softenEdges(filled, width, height, times = 3) {
  let pixels = filled;
  for (let i = 0; i < times; i++) pixels = soften(soften(pixels, width, height, 1), width, height, width);
  return pixels;
}

/** A picture of how far inside its banks the water is. polygons and lines are lists of [x, z]. */
export function bakeBanks({ x0, x1, z0, z1 }, polygons, lines, lineWidth) {
  const canvas = document.createElement('canvas');
  const [width, height] = [Math.ceil((x1 - x0) / METRES), Math.ceil((z1 - z0) / METRES)];
  Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = context.strokeStyle = '#fff';
  context.lineWidth = lineWidth / METRES;
  const trace = (points) => {
    context.beginPath();
    points.forEach(([x, z]) => context.lineTo((x - x0) / METRES, (z - z0) / METRES));
  };
  for (const polygon of polygons) {
    trace(polygon);
    context.fill();
  }
  for (const line of lines) {
    trace(line);
    context.stroke();
  }
  const { data } = context.getImageData(0, 0, width, height);
  const filled = Uint8ClampedArray.from({ length: width * height }, (_, i) => data[i * 4 + 3]);
  const texture = new THREE.DataTexture(new Uint8Array(softenEdges(filled, width, height).buffer), width, height, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, box: new THREE.Vector4(x0, z0, width * METRES, height * METRES) };
}
