"""Writes Kerala's dams and the lakes behind them to src/dams/dams.json and src/dams/lakes.json.

Usage: python scripts/build-dams.py <dams.json> <water.json>
Both are Overpass answers with `out geom`: Kerala's waterway=dam ways, and its reservoirs and named water.
Run scripts/build-heights.py afterwards, which digs the lake beds and the valleys below the dams.
"""
import json
import math
import pathlib
import sys

import numpy as np

from roadside import ROOT, roads_near, world

SHORE_DETAIL = 20  # metres a drawn shoreline may stray from the mapped one
SMALLEST_ISLAND = 25000  # square metres
FREEBOARD = {'earth': 3.2}  # metres from full water to the crest; other kinds use 2.4

# id: name, kind, map outline, height above the river bed, full water level, gates
# Sizes and levels are from KSEB, Irrigation Department and Wikipedia figures. Where none is
# published, the level is the surveyed height of the shore.
DAMS = {
    'idukki': ('Idukki Arch Dam', 'arch', 1173090303, 168.9, 732.6, 0),
    'cheruthoni': ('Cheruthoni Dam', 'gravity', 1173097200, 138.2, 732.6, 5),
    'kulamavu': ('Kulamavu Dam', 'gravity', 384311629, 100, 732.6, 0),
    'mullaperiyar': ('Mullaperiyar Dam', 'masonry', 804274902, 53.7, 867.4, 13),
    'mattupetty': ('Mattupetty Dam', 'gravity', 44141031, 83.4, 1599.6, 3),
    'kundala': ('Kundala Dam', 'gravity', 44138558, 32.3, 1758.7, 5),
    'ponmudi': ('Ponmudi Dam', 'gravity', 799124056, 57.6, 707.8, 3),
    'anayirangal': ('Anayirangal Dam', 'earth', 617351739, 34.1, 1207, 0),
    'kallarkutty': ('Kallarkutty Dam', 'gravity', 799019904, 43, 456.6, 5),
    'malankara': ('Malankara Dam', 'barrage', 961495282, 23, 42, 6),
    'sengulam': ('Sengulam Dam', 'gravity', 959178844, 26.8, 847.6, 3),
    'idamalayar': ('Idamalayar Dam', 'gravity', 818719808, 102.8, 169, 4),
    'peringalkuthu': ('Peringalkuthu Dam', 'gravity', 469498708, 36.9, 424, 7),
    'sholayar': ('Sholayar Dam', 'gravity', 858258012, 66, 811.7, 3),
    'chimmini': ('Chimmini Dam', 'earth', 51816758, 58.5, 76.4, 4),
    'peechi': ('Peechi Dam', 'masonry', 369053086, 49.8, 79.2, 4),
    'vazhani': ('Vazhani Dam', 'earth', 814458151, 48, 62.5, 4),
    'malampuzha': ('Malampuzha Dam', 'masonry', 39391396, 38.1, 115.1, 4),
    'walayar': ('Walayar Dam', 'earth', 195347965, 20.4, 203, 3),
    'pothundi': ('Pothundi Dam', 'earth', 1457500812, 32.6, 108.2, 3),
    'mangalam': ('Mangalam Dam', 'earth', 369617400, 29.4, 77.9, 6),
    'meenkara': ('Meenkara Dam', 'earth', 203608649, 18.9, 156.4, 0),
    'chulliyar': ('Chulliyar Dam', 'earth', 380188639, 30.5, 154.1, 0),
    'kanjirapuzha': ('Kanjirapuzha Dam', 'masonry', 489736951, 30.8, 97.5, 3),
    'siruvani': ('Siruvani Dam', 'masonry', 203608636, 57, 878.5, 0),
    'parambikulam': ('Parambikulam Dam', 'masonry', 601199526, 73, 564.0, 3),
    'thunakkadavu': ('Thunakkadavu Dam', 'masonry', 601218420, 26, 546.0, 3),
    'banasura': ('Banasura Sagar Dam', 'earth', 159119566, 38.5, 752.0, 0),
    'karapuzha': ('Karapuzha Dam', 'barrage', 810414624, 24, 758.0, 3),
    'kakkayam': ('Kakkayam Dam', 'gravity', 159119569, 36, 740.0, 4),
    'peruvannamuzhi': ('Peruvannamuzhi Dam', 'gravity', 159119572, 36, 44.4, 4),
    'pazhassi': ('Pazhassi Barrage', 'barrage', 798322638, 16, 26.5, 16),
    'neyyar': ('Neyyar Dam', 'masonry', 397235812, 56, 84.8, 4),
    'peppara': ('Peppara Dam', 'gravity', 808713355, 36.5, 114.0, 4),
    'aruvikkara': ('Aruvikkara Dam', 'barrage', 386034996, 14, 46.6, 6),
    'thenmala': ('Thenmala Parappar Dam', 'gravity', 240922948, 85.4, 115.8, 3),
    'kakki': ('Kakki Dam', 'gravity', 286438812, 116.1, 981.5, 0),
    'anathodu': ('Anathodu Dam', 'gravity', 616741128, 51.8, 981.5, 4),
    'pamba': ('Pamba Dam', 'gravity', 616741126, 57.2, 986.3, 6),
    'moozhiyar': ('Moozhiyar Dam', 'gravity', 286441503, 30, 192.6, 3),
}
AGAINST_DAM = 45  # shore points this close to a dam are drawn up to its face
FACE = 1.5
NEAREST = 400  # a lake whose shore is this close to a dam is held by it


def thin(points, tolerance):
    """Drops points that stray less than the tolerance, which may differ from point to point."""
    points = np.asarray(points, 'f8')
    tolerance = np.broadcast_to(tolerance, len(points))
    keep = np.zeros(len(points), bool)
    keep[[0, -1]] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        along = points[b] - points[a]
        away = points[a + 1:b] - points[a]
        length = math.hypot(*along)
        gap = np.abs(along[0] * away[:, 1] - along[1] * away[:, 0]) / length if length > 1 else np.hypot(*away.T)
        gap = gap / tolerance[a + 1:b]
        at = int(gap.argmax())
        if gap[at] > 1:
            keep[a + 1 + at] = True
            stack += [(a, a + 1 + at), (a + 1 + at, b)]
    return points[keep]


def area(ring):
    x, z = np.asarray(ring).T
    return abs(float(np.dot(x, np.roll(z, 1)) - np.dot(z, np.roll(x, 1)))) / 2


def inside(rings, x, z):
    hit = np.zeros(np.broadcast(x, z).shape, bool)
    for ring in rings:
        ring = np.asarray(ring)
        for (ax, az), (bx, bz) in zip(ring, np.roll(ring, -1, axis=0)):
            if az != bz:
                hit ^= ((az > z) != (bz > z)) & (x < (bx - ax) * (z - az) / (bz - az) + ax)
    return hit


def along(points, count):
    points = np.asarray(points, 'f8')
    reach = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    at = np.linspace(0, reach[-1], count)
    return np.stack([np.interp(at, reach, points[:, k]) for k in (0, 1)], 1)


def crest(points):
    """The line down the middle of a dam mapped as an outline, or the mapped line itself."""
    points = np.array(points)
    if tuple(points[0]) != tuple(points[-1]):
        return points
    ring = points[:-1]
    gaps = np.hypot(*(ring[:, None] - ring[None]).transpose(2, 0, 1))
    a, b = sorted(np.unravel_index(gaps.argmax(), gaps.shape))
    count = max(9, int(gaps.max() / 12))
    return (along(ring[a:b + 1], count) + along(np.concatenate([ring[b:], ring[:a + 1]])[::-1], count)) / 2


def join(ways):
    """Joins a lake's mapped shore pieces into closed rings."""
    rest = [[world(p['lon'], p['lat']) for p in way] for way in ways if len(way) > 1]
    rings = []
    while rest:
        ring = rest.pop()
        while ring[0] != ring[-1]:
            found = next((i for i, way in enumerate(rest) if ring[-1] in (way[0], way[-1])), None)
            if found is None:
                break
            way = rest.pop(found)
            ring += (way if way[0] == ring[-1] else way[::-1])[1:]
        if len(ring) > 3:
            rings.append(ring[:-1] if ring[0] == ring[-1] else ring)
    return rings


def shoreline(ring, crests):
    """A lake's outline in few points, drawn right up to the wet face of each dam."""
    points = np.array(ring + ring[:1], 'f8')
    tolerance = np.full(len(points), float(SHORE_DETAIL))
    for line in crests:
        dense = along(line, 200)
        ahead = np.gradient(dense, axis=0)
        ahead /= np.hypot(*ahead.T)[:, None]
        gaps = np.hypot(*(points[:, None] - dense[None]).transpose(2, 0, 1))
        near, away = gaps.argmin(1), gaps.min(1)
        held = away < AGAINST_DAM
        points[held] = (dense + np.stack([ahead[:, 1], -ahead[:, 0]], 1) * FACE)[near[held]]
        tolerance[away < 90] = 2
        tolerance[held] = 0.4
    return thin(points, tolerance)[:-1]


def arrival(dam, rings):
    """A place on the road below the dam that looks up at it, or failing that the nearest road."""
    middle = along(dam['crest'], 3)[1]
    roads = roads_near(*middle)
    at = (roads[:, :2] + roads[:, 2:]) / 2
    ways = roads[:, 2:] - roads[:, :2]
    keep = (np.hypot(*ways.T) > 6) & (np.hypot(*(at - middle).T) < 1500) & ~inside(rings, *at.T)
    if not keep.any():
        return None
    at, ways = at[keep], ways[keep]
    to = middle - at
    away = np.hypot(*to.T)
    dense = along(dam['crest'], 60)
    gap = np.hypot(*(at[:, None] - dense[None]).transpose(2, 0, 1)).min(1)
    first, last = np.array(dam['crest'][0]), np.array(dam['crest'][-1])
    ahead = (last - first) / np.hypot(*(last - first))
    below = (at - middle) @ np.array([-ahead[1], ahead[0]]) > 20
    facing = np.abs((ways * to).sum(1)) / (np.hypot(*ways.T) * away)
    best = int((np.abs(gap - 70 - dam['height']) + 160 * ~below + 90 * (1 - facing)).argmin())
    way = ways[best] * (1 if ways[best] @ to[best] >= 0 else -1)
    return [round(float(at[best][0]), 1), round(float(at[best][1]), 1), round(math.atan2(way[0], way[1]), 4)]


def onto_road(line, reach=25):
    """The road along the top of a dam is mapped a little to one side of it, so the dam moves under its road."""
    dense = along(line, 160)
    roads = roads_near(*dense[80], 1500 + reach)
    if not len(roads):
        return line
    start, way = roads[:, :2], roads[:, 2:] - roads[:, :2]
    t = np.clip(((dense[:, None] - start) * way).sum(2) / np.maximum((way ** 2).sum(1), 1e-6), 0, 1)
    spots = start + t[..., None] * way
    gaps = np.hypot(*(spots - dense[:, None]).transpose(2, 0, 1))
    if (gaps.min(1) < reach).mean() < 0.95:
        return line
    return thin(spots[np.arange(len(dense)), gaps.argmin(1)], 0.6)


def main():
    outlines = {e['id']: e for e in json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf8'))['elements']}
    waters = []
    for item in json.loads(pathlib.Path(sys.argv[2]).read_text(encoding='utf8'))['elements']:
        members = [m for m in item.get('members', []) if m['type'] == 'way' and m.get('geometry')]
        shores = join([m['geometry'] for m in members if m['role'] != 'inner'] or [item.get('geometry', [])])
        shores = [ring for ring in shores if area(ring) > SMALLEST_ISLAND]
        if shores:
            waters.append((item['id'], shores, join([m['geometry'] for m in members if m['role'] == 'inner'])))

    dams, lakes = [], {}
    for key, (name, kind, way, height, water, gates) in DAMS.items():
        line = thin(crest([world(p['lon'], p['lat']) for p in outlines[way]['geometry']]), 0.6)
        middle = along(line, 41)
        ahead = np.gradient(middle, axis=0)
        ahead /= np.hypot(*ahead.T)[:, None]
        left = np.stack([ahead[:, 1], -ahead[:, 0]], 1)
        held = None
        for lake in waters:
            ends = np.concatenate(lake[1])
            if np.hypot(*(ends[:, None] - middle[None, ::4]).transpose(2, 0, 1)).min() > NEAREST:
                continue
            wet = [sum(inside(lake[1], *(middle + left * side * off).T).mean() for off in (25, 50, 90, 150)) for side in (1, -1)]
            size = sum(map(area, lake[1]))
            if max(wet) > 0.25 and (held is None or size > held[0]):
                held = size, lake, wet
        if held is None:
            print('no lake for', name)
            continue
        _, (number, shores, islands), wet = held
        if wet[1] > wet[0]:  # always keep the water on the left when walking along the crest
            line = line[::-1]
        line = onto_road(line)
        lake = lakes.setdefault(number, {'level': water, 'shores': shores, 'islands': islands, 'dams': []})
        lake['level'] = lake['level'] or water
        lake['dams'].append(key)
        dams.append({'id': key, 'name': name, 'kind': kind, 'height': height, 'gates': gates, 'lake': number, 'crest': np.round(line, 1).tolist()})
        print(f'{name:26} {np.hypot(*np.diff(line, axis=0).T).sum():6.0f} m  lake {number}  wet {wet[0]:.2f}/{wet[1]:.2f}')

    names = {number: i for i, number in enumerate(lakes)}
    for dam in dams:
        lake = lakes[dam['lake']]
        dam['top'] = round(lake['level'] + FREEBOARD.get(dam['kind'], 2.4), 1)
        dam['lake'] = names[dam['lake']]
    drawn = []
    for lake in lakes.values():
        rings = [shoreline(ring, [dam['crest'] for dam in dams if dam['id'] in lake['dams']]) for ring in lake['shores']]
        rings += [thin(ring + ring[:1], SHORE_DETAIL)[:-1] for ring in lake['islands'] if area(ring) > SMALLEST_ISLAND]
        drawn.append({'level': lake['level'], 'shores': len(lake['shores']), 'rings': [np.round(ring).astype(int).ravel().tolist() for ring in rings if len(ring) > 2]})
        for dam in dams:
            if dam['id'] in lake['dams']:
                dam['start'] = arrival(dam, rings)
                print(dam['name'], dam['start'])
    folder = ROOT / 'src/dams'
    for name, items in (('dams', dams), ('lakes', drawn)):
        (folder / f'{name}.json').write_text('[\n' + ',\n'.join(json.dumps(item, separators=(',', ':')) for item in items) + '\n]\n', encoding='utf8')
    print(len(dams), 'dams,', len(drawn), 'lakes,', sum(len(r) // 2 for lake in drawn for r in lake['rings']), 'shore points')


main()
