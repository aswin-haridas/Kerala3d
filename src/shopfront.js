// All fixtures sit on the existing 2.6 m deep shop slab, clear of the carriageway.
export function dressShop(put, width, front, style) {
  const trim = parseInt(style.trim.slice(1), 16);
  const x = style.side * (width / 2 - 0.85);
  const z = front + 1.52;
  const box = (dx, y, w, h, d, color) => put('details', x + dx, y, z, w, h, d, color);
  for (let i = 0; i < style.stripes; i++) {
    put('details', 0, 3.046 + 0.15 * (i + 0.5) / style.stripes, front + 2.21,
      width + 0.12, 0.075 / style.stripes, 0.018, trim);
  }
  if (style.prop === 'bench') {
    for (const dx of [-0.46, 0.46]) box(dx, 0.44, 0.08, 0.4, 0.36, 0x45372e);
    box(0, 0.68, 1.26, 0.08, 0.42, 0x955631);
  } else if (style.prop === 'barrel') {
    put('tanks', x, 0.69, z, 0.61, 0.9, 0.61, 0x386177);
    for (const y of [0.36, 1.04]) put('tanks', x, y, z, 0.63, 0.04, 0.63, 0x233744);
  } else {
    box(0, 0.45, 0.78, 0.42, 0.43, 0xa45235);
    box(0, 0.66, 0.84, 0.07, 0.47, 0xc97954);
    for (const dx of [-0.22, 0, 0.22]) box(dx, 0.79, 0.23, dx ? 0.28 : 0.46, 0.32, dx ? 0x436630 : 0x668338);
  }
}
