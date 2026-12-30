export function createGrid(cellSize) {
  const cells = new Map();
  const index = (value) => Math.floor(value / cellSize);
  const key = (cx, cz) => cx * 65536 + cz;

  return {
    add(item, x, z, reach) {
      for (let cx = index(x - reach); cx <= index(x + reach); cx++) {
        for (let cz = index(z - reach); cz <= index(z + reach); cz++) {
          const k = key(cx, cz);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(item);
        }
      }
    },
    near(x, z) {
      return cells.get(key(index(x), index(z))) ?? [];
    },
  };
}

export function createColliders() {
  const grid = createGrid(12);
  const margin = 4;
  return {
    near: grid.near,
    add(box) {
      grid.add(box, box.x, box.z, Math.hypot(box.hw, box.hd) + margin);
    },
    blocks(x, z, radius) {
      return grid.near(x, z).some((box) => overlapsBox(x, z, radius, box));
    },
  };
}

export function overlapsBox(x, z, radius, { x: bx, z: bz, hw, hd, r = 0 }) {
  const dx = x - bx;
  const dz = z - bz;
  const across = dx * Math.cos(r) - dz * Math.sin(r);
  const along = dx * Math.sin(r) + dz * Math.cos(r);
  return Math.abs(across) < hw + radius && Math.abs(along) < hd + radius;
}
