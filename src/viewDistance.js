const KEY = 'kerala3d_view_distance';

/** cells: 1,040 m map squares each way; reach: multiplies how far Kochi's scenery shows; haze: multiplies the fog. */
export const VIEW_DISTANCES = {
  low: { cells: 1, far: 4200, reach: 1, haze: 1, trees: 700 },
  medium: { cells: 2, far: 9000, reach: 1.4, haze: 0.6, trees: 1500 },
  high: { cells: 3, far: 15000, reach: 1.8, haze: 0.4, trees: 2400 },
};

export const view = { name: 'medium', ...VIEW_DISTANCES.medium };

export function setViewDistance(name) {
  if (!Object.hasOwn(VIEW_DISTANCES, name)) return;
  Object.assign(view, VIEW_DISTANCES[name], { name });
  try {
    localStorage.setItem(KEY, name);
  } catch {}
}

try {
  setViewDistance(localStorage.getItem(KEY));
} catch {}
