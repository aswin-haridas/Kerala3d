import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { insidePolygon, segmentDistance } from '../geometry.mjs';

const read = (file) => JSON.parse(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const { roads, junction, roadPoles, roadside } = read('src/world/geo.json');
const { field, houses, lanes, trees } = read('references/ambattukavu-pocket.json');
const buildings = ['-1_-1', '0_-1', '0_-2', '1_-1', '1_-2', '-1_-2', '2_-1', '2_-2'].flatMap((key) => read(`public/tiles/${key}.json`).buildings);

function edgePoints({ x, z, w, d, r }) {
  return [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [0, 0]].map(([i, k]) => {
    const [across, along] = [(i * w) / 2, (k * d) / 2];
    return [x + across * Math.cos(r) + along * Math.sin(r), z - across * Math.sin(r) + along * Math.cos(r)];
  });
}
const contains = ({ x, z, w, d, r }, [px, pz]) => Math.abs((px - x) * Math.cos(r) - (pz - z) * Math.sin(r)) < w / 2
  && Math.abs((px - x) * Math.sin(r) + (pz - z) * Math.cos(r)) < d / 2;
const placed = houses.map(([x, z]) => buildings.find((b) => b.x === x && b.z === z));

test('every hand-placed house is in the map, off the lanes and clear of its neighbours', () => {
  placed.forEach((house, i) => {
    assert.ok(house, `house ${houses[i]} is missing`);
    edgePoints(house).forEach((p) => roads.forEach(({ points, width }) => points.slice(1).forEach((b, k) => {
      assert.ok(segmentDistance(p, points[k], b).d > width / 2, `house ${houses[i]} stands on a lane`);
    })));
    buildings.filter((other) => other !== house).forEach((other) => {
      assert.ok(!edgePoints(house).some((p) => contains(other, p)) && !edgePoints(other).some((p) => contains(house, p)), `house ${houses[i]} overlaps ${other.x},${other.z}`);
    });
  });
});

test('every hand-placed lane is in the map and joins another road', () => {
  lanes.forEach((lane) => {
    const own = roads.find(({ points }) => Math.hypot(points[0][0] - lane[0][0], points[0][1] - lane[0][1]) < 0.2 && points.length === lane.length);
    assert.ok(own, `lane at ${lane[0]} is missing`);
    const joins = [lane[0], lane.at(-1)].some((end) => roads.some((road) => road !== own
      && road.points.slice(1).some((b, k) => segmentDistance(end, road.points[k], b).d < road.width / 2 + own.width / 2)));
    assert.ok(joins, `lane at ${lane[0]} joins nothing`);
  });
});

test('the Kunnathery junction keeps its field open and its stalls off the asphalt', () => {
  const planted = ['1_-1', '1_-2', '2_-1', '2_-2'].flatMap((key) => read(`public/tiles/${key}.json`).trees).filter((tree) => insidePolygon(tree, field));
  assert.equal(planted.length, trees.filter((tree) => insidePolygon(tree, field)).length);
  ['kiosk', 'blueBox', 'stall', 'cart', 'plaque', 'bareTree'].forEach((name) => {
    assert.ok(!insidePolygon(junction[name], junction.apron), `${name} stands on the asphalt`);
  });
});

test('nothing beside the Kunnathery road blocks the driving lanes', () => {
  const spots = [...roadPoles, ...roadside.parapets, roadside.stripedGuard, roadside.noticeBoard, roadside.metroJuice, roadside.machans, roadside.container, roadside.teaShopBoard, roadside.propertyBoard, roadside.van].map(({ at }) => at).concat(roadside.banner.posts);
  spots.forEach((spot) => roads.forEach(({ points, width }) => points.slice(1).forEach((b, k) => {
    assert.ok(segmentDistance(spot, points[k], b).d > width / 2 + 0.3, `${spot} stands on a lane`);
  })));
});
