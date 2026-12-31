import { closestOnLine, distance, frames } from '../geometry/polyline.js';

const HALF_OPENING = 9;

export function splitMedian(centre, openings) {
  const distances = frames(centre).map(({ along }) => along);
  const length = distances.at(-1);
  const gaps = openings.map(([x, z]) => {
    const point = closestOnLine(x, z, centre).fraction * (centre.length - 1);
    const index = Math.min(centre.length - 2, Math.floor(point));
    const along = distances[index] + (point - index) * distance(centre[index], centre[index + 1]);
    return [Math.max(0, along - HALF_OPENING), Math.min(length, along + HALF_OPENING)];
  }).sort(([a], [b]) => a - b);

  const at = (along) => {
    const next = distances.findIndex((d, i) => i > 0 && d >= along);
    if (next < 0) return centre.at(-1);
    const before = next - 1;
    const t = (along - distances[before]) / (distances[next] - distances[before]);
    return centre[before].map((v, k) => v + (centre[next][k] - v) * t);
  };
  const slice = (start, end) => [
    at(start), ...centre.filter((_, i) => distances[i] > start && distances[i] < end), at(end),
  ];

  const solids = [];
  const openingsAlong = [];
  let end = 0;
  for (const [from, to] of gaps) {
    if (from > end) solids.push(slice(end, from));
    if (from <= end && openingsAlong.length) {
      openingsAlong.at(-1)[1] = Math.max(end, to);
    } else {
      openingsAlong.push([from, to]);
    }
    end = Math.max(end, to);
  }
  if (end < length) solids.push(slice(end, length));
  return { solids, gaps: openingsAlong.map(([from, to]) => slice(from, to)) };
}
