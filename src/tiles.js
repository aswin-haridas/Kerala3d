export const TILE = 260;

export const tileIndex = (value) => Math.floor(value / TILE);
export const tileKey = (x, z) => `${tileIndex(x)}_${tileIndex(z)}`;
export const tileCentre = (key) => key.split('_').map((index) => (Number(index) + 0.5) * TILE);
export const tileNeighbours = (key) => {
  const [column, row] = key.split('_').map(Number);
  return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => `${column + dx}_${row + dz}`)).filter((other) => other !== key);
};

export const SPECIES = ['tree', 'palm', 'jackfruit', 'mango'];
