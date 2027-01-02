const CHOICE_KEY = 'kerala3d_view_distance_choice';
const OLD_KEY = 'kerala3d_view_distance';
const STRONG_GPU = /\bRTX\b|\bRX [5-9]\d{3}|GTX 1(0[78]0|66)|Arc\(TM\) [AB]\d{3}|Apple M\d+ (Pro|Max|Ultra)/i;
const INTEL_ARC = /Arc\(TM\) [AB]\d{3}/i;
const WEAK_GPU = /swiftshader|llvmpipe|softpipe|software rasterizer|Intel.*(?:Iris|HD|UHD|Graphics)|Mali|Adreno|PowerVR|GeForce (?:MX|GT |GTX (?:[4-9]\d{2}|10[0-5]\d|16[0-5]\d))|Radeon(?:\(TM\))? Graphics|Radeon Vega/i;

/** cells: 1,040 m map squares each way; reach: multiplies how far Kochi's scenery shows; haze: multiplies the fog. */
export const VIEW_DISTANCES = {
  low: { cells: 1, far: 4200, reach: 1, haze: 1, trees: 700 },
  medium: { cells: 2, far: 9000, reach: 1.4, haze: 0.6, trees: 1500 },
  high: { cells: 3, far: 15000, reach: 1.8, haze: 0.4, trees: 2400 },
};

export function viewDistanceFor({ gpu = '', cores = 4, memory = 8 }) {
  if ((WEAK_GPU.test(gpu) && !INTEL_ARC.test(gpu)) || cores <= 4 || memory <= 4) return 'low';
  return STRONG_GPU.test(gpu) && cores >= 6 ? 'high' : 'medium';
}

/** behind: also show what is behind the camera, for the rear-view mirror. */
export const view = { behind: false, choice: 'auto', recommended: 'medium', name: 'medium', ...VIEW_DISTANCES.medium };

function applyChoice() {
  const name = view.choice === 'auto' ? view.recommended : view.choice;
  Object.assign(view, VIEW_DISTANCES[name], { name });
}

export function matchViewDistance(device) {
  view.recommended = viewDistanceFor(device);
  applyChoice();
}

/** Lower Auto's recommendation at runtime without changing a player's saved choice. */
export function recommendViewDistance(choice) {
  if (!Object.hasOwn(VIEW_DISTANCES, choice)) return;
  view.recommended = choice;
  applyChoice();
}

export function setViewDistance(choice) {
  if (choice !== 'auto' && !Object.hasOwn(VIEW_DISTANCES, choice)) return;
  view.choice = choice;
  applyChoice();
  try {
    localStorage.setItem(CHOICE_KEY, choice);
  } catch {}
}

function savedChoice() {
  const old = localStorage.getItem(OLD_KEY);
  return localStorage.getItem(CHOICE_KEY) ?? (old === 'medium' ? 'auto' : old);
}

try {
  setViewDistance(savedChoice());
} catch {}
