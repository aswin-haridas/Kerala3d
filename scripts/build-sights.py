"""Writes Kerala's famous places to src/sights/sights.json: where each one is, where a visitor arrives, and its size.

Usage: python scripts/build-sights.py <folder of SRTM .hgt.gz tiles>
Run scripts/build-heights.py afterwards, which cuts the cliffs of the waterfalls.
"""
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np

from roadside import ROOT, roads_near, world

# name: latitude, longitude
BEACHES = {
    'Kovalam Beach': (8.3853, 76.9781), 'Varkala Cliff and Beach': (8.7361, 76.7026), 'Shankhumugham Beach': (8.4826, 76.9085),
    'Kollam Beach': (8.8743, 76.5892), 'Alappuzha Beach': (9.4838, 76.3194), 'Marari Beach': (9.6035, 76.2979), 'Cherai Beach': (10.1442, 76.1773),
    'Chavakkad Beach': (10.5696, 76.009), 'Ponnani Beach': (10.782, 75.9133), 'Kozhikode Beach': (11.2555, 75.7692), 'Kappad Beach': (11.385, 75.718),
    'Muzhappilangad Drive-in Beach': (11.7944, 75.441), 'Dharmadam Beach': (11.7744, 75.455), 'Payyambalam Beach': (11.8815, 75.343),
}
VIEWS = {
    'Munnar Tea Gardens': (10.0902, 77.0878), 'Anamudi View, Eravikulam': (10.1493, 77.0822), 'Top Station': (10.1227, 77.2437), 'Kalvari Mount': (9.8162, 77.0199),
    'Vagamon Hills': (9.6893, 76.9072), 'Illikkal Kallu': (9.7527, 76.8214), 'Ponmudi Hills': (8.7657, 77.1129), 'Thekkady Boat Landing': (9.5804, 77.18),
    'Edakkal Caves': (11.6267, 76.2355), 'Lakkidi View, Wayanad Pass': (11.5118, 76.0188), 'Pookode Lake': (11.5423, 76.0273), 'Ranipuram Hills': (12.4206, 75.3504),
    'Seetharkundu View, Nelliyampathy': (10.5555, 76.7095), 'Sabarimala Temple': (9.4346, 77.0814), 'Nehru Trophy Boat Race, Punnamada': (9.5007, 76.3533),
    'Kumarakom Backwaters': (9.6175, 76.43), 'Guruvayur Temple': (10.5944, 76.0394), 'Vadakkunnathan Temple, Thrissur': (10.5243, 76.2144),
    'Napier Museum': (8.5089, 76.9551), 'Palakkad Fort': (10.7637, 76.6552), 'St. Angelo Fort, Kannur': (11.854, 75.3718),
}
# name: latitude, longitude, metres tall, metres wide, how many steps the water takes
FALLS = {
    'Athirappilly Falls': (10.2848, 76.5691, 25, 100, 1), 'Vazhachal Falls': (10.3005, 76.5919, 12, 90, 5), 'Cheeyappara Falls': (10.0541, 76.8299, 45, 16, 7),
    'Valara Falls': (10.0466, 76.8395, 35, 12, 3), 'Attukad Falls': (10.0535, 77.0586, 35, 12, 2), 'Lakkom Falls': (10.189, 77.1112, 20, 10, 2),
    'Thoovanam Falls': (10.287, 77.1878, 26, 22, 1), 'Soochipara Falls': (11.5112, 76.1634, 61, 14, 3), 'Meenmutty Falls, Wayanad': (11.5284, 76.2367, 90, 18, 3),
    'Arippara Falls': (11.4381, 76.0464, 14, 26, 3), 'Adyanpara Falls': (11.3546, 76.2032, 20, 24, 5), 'Palaruvi Falls': (8.9418, 77.1654, 60, 9, 1),
    'Meenmutty Falls, Kallar': (8.7118, 77.1374, 30, 14, 2), 'Perumthenaruvi Falls': (9.4129, 76.8759, 18, 60, 3),
}
# name: latitude, longitude, metres tall, sides, colours from the foot up, how they are painted
LIGHTHOUSES = {
    'Vizhinjam Lighthouse, Kovalam': (8.3829, 76.9796, 36, 24, ['#f4f1ea', '#b5251f'], 'bands'), 'Anchuthengu Lighthouse': (8.6635, 76.7644, 40, 24, ['#f4f1ea', '#22262a'], 'bands'),
    'Thangassery Lighthouse, Kollam': (8.8806, 76.566, 41, 24, ['#f4f1ea', '#b5251f'], 'spiral'), 'Valiazheekal Lighthouse': (9.1402, 76.4621, 41, 5, ['#f4f1ea', '#b5251f'], 'bands'),
    'Alappuzha Lighthouse': (9.4939, 76.321, 28, 24, ['#f4f1ea', '#b5251f'], 'bands'), 'Manakkodam Lighthouse': (9.7483, 76.2865, 34, 4, ['#f4f1ea', '#22262a'], 'bands'),
    'Kochi Lighthouse, Puthuvype': (9.9984, 76.2215, 46, 4, ['#f4f1ea', '#22262a'], 'bands'), 'Azhikode Lighthouse': (10.2033, 76.1577, 30, 4, ['#f4f1ea', '#b5251f'], 'bands'),
    'Chettuva Lighthouse': (10.5539, 76.0173, 30, 24, ['#f4f1ea', '#22262a'], 'bands'), 'Ponnani Lighthouse': (10.7779, 75.9169, 30, 24, ['#f4f1ea', '#22262a'], 'bands'),
    'Beypore Lighthouse': (11.1582, 75.8058, 30, 6, ['#b5251f', '#f4f1ea'], 'bands'), 'Kozhikode Lighthouse': (11.2584, 75.7692, 15, 24, ['#f4f1ea', '#b5251f'], 'bands'),
    'Kadalur Point Lighthouse': (11.469, 75.6372, 34, 24, ['#f4f1ea', '#22262a'], 'bands'), 'Kannur Lighthouse': (11.8605, 75.3559, 23, 4, ['#f4f1ea', '#b5251f'], 'bands'),
    'Kasaragod Lighthouse': (12.5055, 74.9731, 30, 4, ['#f4f1ea', '#22262a'], 'bands'),
}
# name: latitude, longitude, kind, which way its long side runs in degrees east of north
LANDMARKS = {
    "Jatayu Earth's Center": (8.866, 76.8672, 'jatayu', 60), 'Punalur Suspension Bridge': (9.018, 76.9275, 'hanging-bridge', 65),
    'Azhimala Shiva Statue': (8.3567, 77.0111, 'shiva', 225), 'Thirteen Arch Bridge': (8.96725, 77.09097, 'arches', 70),
}

survey = {}


def surveyed(folder, x, z):
    lon = 76.342 + (np.asarray(x) - 176.77) / (111320 * math.cos(math.radians(10.0795)))
    lat = 10.0795 - (np.asarray(z) + 49.49) / 110600
    out = []
    for a, b in zip(lat.ravel(), lon.ravel()):
        key = int(a), int(b)
        if key not in survey:
            survey[key] = np.frombuffer(gzip.open(Path(folder) / f'N{key[0]:02}E{key[1]:03}.hgt.gz').read(), '>i2').reshape(3601, 3601)
        out.append(survey[key][round((key[0] + 1 - a) * 3600), round((b - key[1]) * 3600)])
    return np.array(out, 'f8').reshape(lat.shape)


def downhill(folder, x, z):
    """The way the ground falls over the nearest few hundred metres."""
    turns = np.linspace(0, 2 * np.pi, 24, endpoint=False)
    drop = np.array([surveyed(folder, x + np.sin(t) * np.array([60, 110, 170]), z + np.cos(t) * np.array([60, 110, 170])).mean() for t in turns])
    way = -np.array([(drop * np.sin(turns)).sum(), (drop * np.cos(turns)).sum()])
    return way / (np.hypot(*way) or 1)


def arrival(x, z, best_away=0, facing=None, furthest=6000):
    """The nearest drivable road, turned to face the place; for a waterfall, below it."""
    for reach in (600, 2000, furthest):
        roads = roads_near(x, z, reach)
        at, ways = (roads[:, :2] + roads[:, 2:]) / 2, roads[:, 2:] - roads[:, :2]
        away = np.hypot(*(at - [x, z]).T)
        keep = (np.hypot(*ways.T) > 5) & (away < reach) & (away > best_away * 0.6)
        if keep.any():
            break
    else:
        sys.exit(f'No road near {x}, {z}')
    at, ways, away = at[keep], ways[keep], away[keep]
    cost = np.abs(away - best_away)
    if facing is not None:
        cost = cost + 120 * ((at - [x, z]) @ facing < 0)
    spot = int(cost.argmin())
    way = ways[spot] if ways[spot] @ (np.array([x, z]) - at[spot]) >= 0 else -ways[spot]
    return [round(float(at[spot][0]), 1), round(float(at[spot][1]), 1), round(math.atan2(way[0], way[1]), 4)]


def place(kind, name, x, z, start, **more):
    return {'name': name, 'kind': kind, 'x': round(x, 1), 'z': round(z, 1), 'start': start, **more}


def main():
    dem = sys.argv[1]
    sights = []
    for kind, group in (('beach', BEACHES), ('view', VIEWS)):
        for name, (lat, lon) in group.items():
            x, z = world(lon, lat)
            sights.append(place(kind, name, x, z, arrival(x, z)))
    for name, (lat, lon, height, width, steps) in FALLS.items():
        x, z = world(lon, lat)
        way = downhill(dem, x, z)
        side = np.array([way[1], -way[0]])  # walking along the lip, the river comes from the left, as at a dam
        top = float(np.median(surveyed(dem, x - way[0] * np.array([20, 50, 80]), z - way[1] * np.array([20, 50, 80]))))
        lip = [[round(float(x - side[0] * s), 1), round(float(z - side[1] * s), 1)] for s in (-width / 2, width / 2)]
        sights.append(place('waterfall', name, x, z, arrival(x, z, 60 + height, way), height=height, width=width, steps=steps, top=round(top, 1), lip=lip))
    for name, (lat, lon, height, sides, colors, paint) in LIGHTHOUSES.items():
        x, z = world(lon, lat)
        sights.append(place('lighthouse', name, x, z, arrival(x, z, 45), height=height, sides=sides, colors=colors, paint=paint))
    for name, (lat, lon, kind, turn) in LANDMARKS.items():
        x, z = world(lon, lat)
        # Turned so that its face, or its long side for a bridge, looks along the bearing.
        turned = math.radians(180 - turn if kind == 'shiva' else 90 - turn)
        sights.append(place(kind, name, x, z, arrival(x, z, 90), turn=round(turned, 3)))
    for sight in sights:
        gap = math.hypot(sight['start'][0] - sight['x'], sight['start'][1] - sight['z'])
        print(f"{sight['name']:36} {sight['kind']:12} road {gap:6.0f} m", sight.get('top', ''))
    (ROOT / 'src/sights').mkdir(exist_ok=True)
    (ROOT / 'src/sights/sights.json').write_text('[\n' + ',\n'.join(json.dumps(s, separators=(',', ':'), ensure_ascii=False) for s in sights) + '\n]\n', encoding='utf8')


main()
