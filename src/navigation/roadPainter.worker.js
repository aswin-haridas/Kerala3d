import { createRoadPainter } from './roadPainter.js';

let paint;
let asked;
let waiting = false;

function draw() {
  waiting = false;
  if (!asked) return;
  const { view, width, height, ratio } = asked;
  const canvas = new OffscreenCanvas(width, height);
  // Painted by the processor, because the graphics chip would hold up the whole map while it drew thousands of roads.
  paint(canvas.getContext('2d', { willReadFrequently: true }), view, ratio);
  const picture = canvas.transferToImageBitmap();
  postMessage({ picture, view }, [picture]);
}

/** Many squares can arrive together, so they are drawn together. */
function drawSoon() {
  if (waiting) return;
  waiting = true;
  setTimeout(draw, 60);
}

onmessage = ({ data }) => {
  paint ??= createRoadPainter(data.folder, drawSoon);
  if (!data.view) return;
  asked = data;
  draw();
};
