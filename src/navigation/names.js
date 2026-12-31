const STYLES = [
  { font: '700 15px system-ui, sans-serif', color: '#ffffff', dot: 3.2, below: Infinity },
  { font: '600 13px system-ui, sans-serif', color: '#ffffff', dot: 2.4, below: 190 },
  { font: '500 12px system-ui, sans-serif', color: '#e8eef0', dot: 1.8, below: 45 },
];
const DISTRICT = { font: '700 13px system-ui, sans-serif', color: '#ffe9a8', above: 60 };
const AROUND = [[0, 0], [0, -22], [0, 22], [34, 0], [-34, 0], [34, -24], [-34, 24], [34, 24], [-34, -24]];
const SIGHT = { font: '500 12px system-ui, sans-serif', color: '#a8ecc0', dot: 2.2, below: 45 };
const GAP = 5;

/** Chooses which names fit, most important first, so that none overlap. */
export function placeNames({ districts, places, sights = [] }, { x0, z0, metresPerPixel, width, height }, measure) {
  const taken = [];
  const placed = [];
  const fits = (box) => box[0] > -box[2] && box[1] > -box[3] && box[0] < width && box[1] < height
    && !taken.some(([x, y, w, h]) => box[0] < x + w + GAP && box[0] + box[2] + GAP > x && box[1] < y + h + GAP && box[1] + box[3] + GAP > y);
  const put = (text, x, z, style, isPlace) => {
    const wide = measure(text, style.font);
    const [px, py] = [(x - x0) / metresPerPixel, (z - z0) / metresPerPixel];
    // A place's name sits beside its dot, on whichever side has room; a district's is centred, or close to that.
    const spots = isPlace ? [[px + 7, py], [px - 7 - wide, py]] : AROUND.map(([dx, dy]) => [px - wide / 2 + dx, py + dy]);
    for (const [left, middle] of spots) {
      const box = [left, middle - 8, wide, 16];
      if (!fits(box)) continue;
      taken.push(box);
      placed.push({ text, x: left, y: middle, dot: isPlace ? [px, py, style.dot] : null, style });
      return;
    }
  };
  const ranked = (rank) => places.filter((place) => place[3] === rank && metresPerPixel < STYLES[rank].below)
    .forEach(([text, x, z]) => put(text, x, z, STYLES[rank], true));
  ranked(0);
  if (metresPerPixel > DISTRICT.above) districts.forEach(([text, x, z]) => put(text.toUpperCase(), x, z, DISTRICT, false));
  ranked(1);
  if (metresPerPixel < SIGHT.below) sights.forEach(({ name, x, z }) => put(name, x, z, SIGHT, true));
  ranked(2);
  return placed;
}

/** Writes district, city and town names over the map, the way a paper map does. */
export function createNames(sights, onChange) {
  let names = { districts: [], places: [] };
  const widths = new Map();
  fetch('kerala/names.json').then((response) => {
    if (!response.ok) throw new Error(`names.json: ${response.status}`);
    return response.json();
  }).then((data) => {
    names = { ...data, sights };
    onChange();
  }).catch(console.error); // the map still works without them

  return (ctx, { x0, z0, metresPerPixel }, ratio) => {
    const measure = (text, font) => {
      const key = font + text;
      if (!widths.has(key)) {
        ctx.font = font;
        widths.set(key, ctx.measureText(text).width);
      }
      return widths.get(key);
    };
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8, 18, 24, 0.85)';
    const view = { x0, z0, metresPerPixel: metresPerPixel * ratio, width: ctx.canvas.width / ratio, height: ctx.canvas.height / ratio };
    for (const { text, x, y, dot, style } of placeNames(names, view, measure)) {
      ctx.fillStyle = style.color;
      if (dot) {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(...dot, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.fill();
      }
      ctx.font = style.font;
      ctx.lineWidth = 3.5;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };
}
