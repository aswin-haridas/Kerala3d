import assert from 'node:assert/strict';
import test from 'node:test';
import { HIGHWAY, METRO_LINE, geo, heightAt, landmark, terrain } from './mapData.js';
import { resample } from '../geometry/polyline.js';
import { polygonGeometry } from '../geometry/shapes.js';
import { drapeArea } from './onGround.js';

const steepestAlong = (line) => {
  const points = resample(line, 10);
  return Math.max(...points.slice(1).map(([x, z], i) => Math.abs(heightAt(x, z) - heightAt(points[i][0], points[i][1])) / 10));
};
const spread = (points) => {
  const heights = points.map(([x, z]) => heightAt(x, z));
  return Math.max(...heights) - Math.min(...heights);
};

test('the land rises and falls without going below the outer plain', () => {
  assert.ok(Math.max(...terrain.heights.slice(0, 9e4)) > 12);
  assert.ok(terrain.heights.every((height) => height >= 0));
});

test('every road stays drivable and the railway stays gentle', () => {
  geo.roads.forEach((road) => assert.ok(steepestAlong(road.points) < 0.18, `${road.name}: ${steepestAlong(road.points)}`));
  assert.ok(steepestAlong(HIGHWAY.centre) < 0.08);
  geo.railTracks.forEach((track) => assert.ok(steepestAlong(track) < 0.065));
});

test('depot sheds and metro stations stand on level ground', () => {
  geo.sheds.forEach(({ x, z, w, d }) => {
    const reach = Math.max(w, d) / 2;
    assert.ok(spread([[x, z], [x - reach, z], [x + reach, z], [x, z - reach], [x, z + reach]]) < 0.3);
  });
  ['ambattukavu-metro', 'muttom-metro', 'kalamassery-metro'].map(landmark).forEach((station) => {
    const platform = METRO_LINE.filter(([x, z]) => Math.hypot(x - station.x, z - station.z) < 60);
    assert.ok(spread(platform) < 0.3);
  });
});

test('the yard surface lies on the land instead of floating over dips', () => {
  const { position } = drapeArea(polygonGeometry(geo.yard, 0, 4)).attributes;
  for (let i = 0; i < position.count; i += 3) {
    const [x, y, z] = ['getX', 'getY', 'getZ'].map((axis) => [0, 1, 2].reduce((sum, corner) => sum + position[axis](i + corner) / 3, 0));
    assert.ok(Math.abs(y - heightAt(x, z)) < 0.05);
  }
});
