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
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] <= weather.hour) i++;
  const a = keys[i - 1], b = keys[i];
  const f = (weather.hour - a[0]) / (b[0] - a[0]);
  const day = MathUtils.lerp(a[1], b[1], f);
  const twilight = MathUtils.lerp(a[2], b[2], f);
  const night = MathUtils.lerp(a[3], b[3], f);
  const elevation = MathUtils.lerp(a[4], b[4], f);
  const azimuth = MathUtils.lerp(a[5], b[5], f);
  const cover = Math.min(1, weather.cloud * 0.68 + weather.rain * 0.32 + weather.mist * 0.25);
  // Keep the night exposure and moonlight even under a full storm deck.
  const shade = cover * (1 - night * 0.86);
  const lit = 1 - shade;
  return {
    weights: [day * lit, twilight * lit, night * lit, shade],
    elevation, azimuth, night, cover,
  };
}

const color = new Color();
const sample = new Color();
export function blendPresets(presets, weights, colors) {
  const result = {};
  const first = presets[0];
  const count = weights.length;
  for (const key in first) {
    const value = first[key];
    if (colors.includes(key)) {
      color.setRGB(0, 0, 0);
      for (let i = 0; i < count; i++) {
        color.add(sample.setHex(presets[i][key]).multiplyScalar(weights[i]));
      }
      result[key] = color.getHex();
    } else if (Array.isArray(value)) {
      const len = value.length;
      const out = new Array(len);
      for (let j = 0; j < len; j++) {
        let sum = 0;
        for (let i = 0; i < count; i++) sum += weights[i] * presets[i][key][j];
        out[j] = sum;
      }
      result[key] = out;
    } else if (typeof value === 'number') {
      let sum = 0;
      for (let i = 0; i < count; i++) sum += weights[i] * presets[i][key];
      result[key] = sum;
    }
  }
  return result;
}
