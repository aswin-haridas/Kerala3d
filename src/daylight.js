import { Color, MathUtils } from 'three';

// Hour, daylight, twilight, night, solar altitude and azimuth.
const keys = [
  [0, 0, 0, 1, -1.2, -180],
  [5, 0, 0, 1, -1.2, -260],
  [6, 0, 1, 0, 6.5, -275],
  [8, 1, 0, 0, 28, -300],
  [10, 1, 0, 0, 50, -322],
  [12, 1, 0, 0, 72, -360],
  [16, 1, 0, 0, 28, -420],
  [18, 0, 1, 0, 6.5, -432],
  [19, 0, 0, 1, -1.2, -460],
  [24, 0, 0, 1, -1.2, -540],
];

export function daylight(weather) {
  const i = keys.findIndex(row => row[0] > weather.hour);
  const a = keys[i - 1], b = keys[i];
  const f = (weather.hour - a[0]) / (b[0] - a[0]);
  const [, day, twilight, night, elevation, azimuth] =
    a.map((v, j) => MathUtils.lerp(v, b[j], f));
  const cover = Math.min(1, weather.cloud * 0.68 + weather.rain * 0.32 + weather.mist * 0.25);
  // Keep the night exposure and moonlight even under a full storm deck.
  const shade = cover * (1 - night * 0.86);
  return {
    weights: [day * (1 - shade), twilight * (1 - shade), night * (1 - shade), shade],
    elevation, azimuth, night, cover,
  };
}

const color = new Color();
const sample = new Color();
export function blendPresets(presets, weights, colors) {
  const result = {};
  const mix = get => weights.reduce((sum, w, i) => sum + w * get(presets[i]), 0);
  for (const [key, value] of Object.entries(presets[0])) {
    if (colors.includes(key)) {
      color.setRGB(0, 0, 0);
      presets.forEach((p, i) => color.add(sample.setHex(p[key]).multiplyScalar(weights[i])));
      result[key] = color.getHex();
    } else if (Array.isArray(value)) {
      result[key] = value.map((_, j) => mix(p => p[key][j]));
    } else if (typeof value === 'number') {
      result[key] = mix(p => p[key]);
    }
  }
  return result;
}
