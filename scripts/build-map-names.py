"""Packs district borders and place names for the full map from OpenStreetMap.

Usage: python scripts/build-map-names.py <districts.json> <places.json>

Both files are Overpass answers for the state of Kerala (ISO3166-2 IN-KL):
districts are its admin_level 5 relations with `out geom`, places its city and town nodes.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DETAIL = 45  # metres a border may stray from the mapped one
LAT0, LON0, X0, Z0 = 10.0795, 76.342, 176.77, -49.49
PER_LON = 111320 * math.cos(math.radians(LAT0))
# The mapped populations are patchy, so the ranks are by hand: 0 is a city, 1 a large town, 2 every other town.
CITIES = 'Thiruvananthapuram Kollam Alappuzha Kottayam Kochi Thrissur Palakkad Malappuram Kozhikode Kannur Kasaragod Pathanamthitta Kalpetta Painavu'.split()
LARGE = '''Varkala Attingal Neyyatinkara Nedumangad Punalur Kottarakkara Karunagapally Adoor Thiruvalla Chengannur Kayamkulam Cherthala
Changanassery Pala Vaikom Thodupuzha Kattappana Munnar Kumily Muvattupuzha Kothamangalam Perumbavoor Angamaly Aluva Chalakudy Kodungallur
Guruvayur Kunnamkulam Irinjalakuda Ottapalam Shoranur Mannarkkad Perinthalmanna Manjeri Tirur Ponnani Nilambur Koyilandy Vadakara Thalassery
Mananthavady Taliparamba Payyanur Kanhangad Nileshwaram Iritty Thamarassery Haripad'''.split() + ['Sultan Bathery']
SKIP = {'Ernakulam', 'Kothaymukku junction', 'Chiravakku', 'Perumba', 'Kappalam'}


def world(lon, lat):
    return [(lon - LON0) * PER_LON + X0, (LAT0 - lat) * 110600 + Z0]


def thin(points):
    points = np.array(points)
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        way = points[b] - points[a]
        size = np.hypot(*way)
        off = points[a + 1:b] - points[a]
        gap = np.abs(off @ [-way[1], way[0]]) / size if size else np.hypot(*off.T)
        at = int(gap.argmax())
        if gap[at] > DETAIL:
            keep.add(a + 1 + at)
            stack += [(a, a + 1 + at), (a + 1 + at, b)]
    return points[sorted(keep)]


def centre(ways):
    """Where a district's name goes: the middle of its widest stretch near its middle."""
    ends = np.concatenate([np.stack([way[:-1], way[1:]], 1) for way in ways])
    low, high = ends[..., 1].min(), ends[..., 1].max()
    best = None
    for share in np.linspace(0.3, 0.7, 17):
        z = low + (high - low) * share
        a, b = ends[:, 0], ends[:, 1]
        cross = (a[:, 1] > z) != (b[:, 1] > z)
        xs = np.sort(a[cross, 0] + (z - a[cross, 1]) / (b[cross, 1] - a[cross, 1]) * (b[cross, 0] - a[cross, 0]))
        for left, right in zip(xs[::2], xs[1::2]):
            if best is None or right - left > best[0]:
                best = (right - left, (left + right) / 2, z)
    return [round(best[1]), round(best[2])]


def main():
    districts, places = (json.loads(Path(name).read_text(encoding='utf8'))['elements'] for name in sys.argv[1:3])
    borders, names = {}, []
    for district in districts:
        ways = {m['ref']: [world(p['lon'], p['lat']) for p in m['geometry']] for m in district['members'] if m['type'] == 'way' and m['role'] in ('outer', '')}
        names.append([district['tags'].get('name:en') or district['tags']['name'], *centre([np.array(way) for way in ways.values()])])
        borders |= ways  # neighbours share the same ways, so each is kept once
    seen, towns = set(), []
    for place in places:
        name = place['tags'].get('name:en') or place['tags'].get('name')
        if not name or name in seen or name in SKIP:
            continue
        seen.add(name)
        towns.append([name, *map(round, world(place['lon'], place['lat'])), 0 if name in CITIES else 1 if name in LARGE else 2])
    missing = {*CITIES, *LARGE} - seen
    if missing:
        sys.exit(f'Not mapped: {missing}')
    lines = [thin(way).round().astype(int).ravel().tolist() for way in borders.values()]
    data = {'districts': sorted(names), 'places': sorted(towns, key=lambda town: (town[3], town[0])), 'borders': lines}
    (ROOT / 'public/kerala/names.json').write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False), encoding='utf8')
    print(len(names), 'districts,', len(towns), 'places,', sum(map(len, lines)) // 2, 'border points')


main()
