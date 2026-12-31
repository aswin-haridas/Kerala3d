"""Packs real heights, beaches, lakes and sea for the whole map into public/heights.

Usage: python scripts/build-heights.py <folder>
The folder holds the NASA/USGS SRTM squares N08E076 to N12E075 (*.hgt.gz) from
https://s3.amazonaws.com/elevation-tiles-prod/skadi/. Needs numpy and scipy.
"""
import concurrent.futures as futures
import gzip
import json
import math
import pathlib
import sys

import numpy as np
from scipy import ndimage as nd

ROOT = pathlib.Path(__file__).parent.parent
STEP, SPAN = 50, 256  # metres between heights, heights along one square
TILE = STEP * SPAN
APRON = (1, 2)  # extra heights around a square, so that it can be smoothed on its own
CELL = 16  # heights along one highland cell
MARGIN = 10000  # hills go on this far past the last mapped road
SEA_LEVEL = -0.22
BEACH_SLOPE, BEACH_WIDTH = 0.035, 100
DEEPEST = -12
LOWEST_LAND = 0.9
PER_LAT, PER_LON = 110600, 111320 * math.cos(math.radians(10.0795))
FINE = 25


def ease(value):
    t = np.clip(value, 0, 1)
    return t * t * (3 - 2 * t)


survey = {}
for path in pathlib.Path(sys.argv[1]).glob('N??E???.hgt.gz'):
    survey[int(path.name[1:3]), int(path.name[4:7])] = np.frombuffer(gzip.open(path).read(), '>i2').reshape(3601, 3601).astype('f4')


def surveyed(x, z):
    """Survey heights at every crossing of the x and z lines."""
    lon = 76.342 + (x - 176.77) / PER_LON
    lat = 10.0795 - (z + 49.49) / PER_LAT
    out = np.full((len(z), len(x)), -50, 'f4')  # squares that were never surveyed are open sea
    for south in np.unique(np.floor(lat)).astype(int):
        rows = np.flatnonzero(np.floor(lat) == south)
        for west in np.unique(np.floor(lon)).astype(int):
            columns = np.flatnonzero(np.floor(lon) == west)
            held = west
            while (south, held) not in survey and held > 75:
                held -= 1  # past the state's eastern border, repeat the last heights
            if (south, held) not in survey or (held < west and west < 76):
                continue
            at = np.meshgrid((south + 1 - lat[rows]) * 3600, np.clip((lon[columns] - held) * 3600, 0, 3600), indexing='ij')
            out[np.ix_(rows, columns)] = nd.map_coordinates(survey[south, held], at, order=1, mode='nearest')
    return out


info = json.loads((ROOT / 'src/world/kerala.json').read_text())
flats = json.loads((ROOT / 'src/offroad/flats.json').read_text())
sites = json.loads((ROOT / 'src/attractions/sites.json').read_text(encoding='utf8'))
dams = json.loads((ROOT / 'src/dams/dams.json').read_text(encoding='utf8'))
lakes = json.loads((ROOT / 'src/dams/lakes.json').read_text())
for fall in json.loads((ROOT / 'src/sights/sights.json').read_text(encoding='utf8')):
    if fall['kind'] == 'waterfall':  # a cliff reaches this far past the water on either side
        ends = np.array(fall['lip'])
        past = (ends[1] - ends[0]) / np.hypot(*(ends[1] - ends[0])) * 60
        dams.append({'kind': 'waterfall', 'crest': [(ends[0] - past).tolist(), (ends[1] + past).tolist()], 'height': fall['height'], 'top': fall['top']})
pack = info['cellSize'] * 4
wanted = set()
for name in info['groups']:
    i, j = (int(n) * pack for n in name.split('_'))
    for a in range((i - MARGIN) // TILE, (i + pack + MARGIN) // TILE + 1):
        for b in range((j - MARGIN) // TILE, (j + pack + MARGIN) // TILE + 1):
            wanted.add((a, b))

# The coastline, worked out for the whole map at once.
i0, j0 = (min(t[k] for t in wanted) - 1 for k in (0, 1))
i1, j1 = (max(t[k] for t in wanted) + 2 for k in (0, 1))
allX, allZ = np.arange(i0 * SPAN, i1 * SPAN) * STEP, np.arange(j0 * SPAN, j1 * SPAN) * STEP
with futures.ThreadPoolExecutor(8) as pool:
    whole = np.vstack(list(pool.map(lambda part: surveyed(allX, part), np.array_split(allZ, 16))))
labels, _ = nd.label(whole < 0)
ocean = labels == labels[len(allZ) // 2, 0]
del labels
near = lambda mask, metres: nd.distance_transform_edt(~mask).astype('f4') * STEP <= metres
core = nd.distance_transform_edt(ocean).astype('f4') * STEP > 700
deepSea = ocean & near(core, 1300)  # leaves out the backwaters

# The survey's shallows slope smoothly up past zero, to meet the noisy land at about 4 m.
# So the sea runs on that far, but never over a mapped road or building.
offshore = nd.distance_transform_edt(~deepSea).astype('f4') * STEP
mapped = np.zeros_like(deepSea)


def mark(name):
    i, j = (int(n) * pack for n in name.split('_'))
    box = offshore[max(0, (j - allZ[0]) // STEP):(j + pack - allZ[0]) // STEP, max(0, (i - allX[0]) // STEP):(i + pack - allX[0]) // STEP]
    if not box.size or box.min() > 3500:
        return
    for records in json.loads(gzip.decompress((ROOT / f'public/kerala/{name}.bin').read_bytes())).values():
        for value, *rest in records:
            line = np.array(rest if value > 0 else rest[0], 'f8').reshape(-1, 2) / 10
            along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
            at = np.linspace(0, along[-1], int(along[-1] // 25) + 2)
            column, row = ((np.interp(at, along, line[:, k]) - start) / STEP for k, start in ((0, allX[0]), (1, allZ[0])))
            mapped[np.round(row).astype(int), np.round(column).astype(int)] = True


for name in info['groups']:
    mark(name)
wet = (whole < 4.5) & ~near(mapped, 60)
grown = nd.binary_propagation(deepSea & wet, mask=wet & (offshore < 3500))
openSea = near(~near(~grown, 160), 160) & grown  # leaves out creeks and river mouths
openSea |= deepSea & wet
toSea = nd.distance_transform_edt(~openSea).astype('f4') - nd.distance_transform_edt(openSea).astype('f4')
toSea = nd.gaussian_filter(toSea * STEP, 1)
del ocean, core, openSea, deepSea, offshore, mapped, wet, grown, whole

if '--coast' in sys.argv:  # only report where the shore is
    for name, (x, z, *_) in info['starts'].items():
        line = toSea[round((z - allZ[0]) / STEP)]
        shore = np.flatnonzero(line > 0)[0] * STEP + allX[0]
        print(name, round(76.342 + (shore - 176.77) / PER_LON, 4), 'at latitude', round(10.0795 - (z + 49.49) / PER_LAT, 3))
    sys.exit()

out = ROOT / 'public/heights'
out.mkdir(exist_ok=True)


def flatShare(x, z):
    """0 on the hand-built flat areas, rising to 1 where the real hills are fully there."""
    share = np.ones((len(z), len(x)), 'f4')
    for flat in flats:
        dx = np.maximum(np.maximum(flat['x0'] - x, x - flat['x1']), 0)[None, :]
        dz = np.maximum(np.maximum(flat['z0'] - z, z - flat['z1']), 0)[:, None]
        share = np.minimum(share, ease((np.hypot(dx, dz) - 60) / 1800))
    return share


def onLake(rings, x, z):
    """Which points of a grid lie on a lake: in its shores, but not on an island."""
    hit = np.zeros((len(z), len(x)), bool)
    for flat in rings:
        ring = np.array(flat, 'f8').reshape(-1, 2)
        for (ax, az), (bx, bz) in zip(ring, np.roll(ring, -1, axis=0)):
            rows = np.flatnonzero((az > z) != (bz > z))
            for row in rows:
                hit[row] ^= x < (bx - ax) * (z[row] - az) / (bz - az) + ax
    return hit


def digLakes(h, sand, x, z):
    """Lake beds a little below the water, with a bare shore just above it, as reservoirs have."""
    for lake in lakes:
        flat = np.concatenate([np.array(ring, 'f8').reshape(-1, 2) for ring in lake['rings']])
        if flat[:, 0].max() < x[0] or flat[:, 0].min() > x[-1] or flat[:, 1].max() < z[0] or flat[:, 1].min() > z[-1]:
            continue
        fine = np.arange(len(x) * 2 - 1) * FINE
        wet = onLake(lake['rings'], x[0] + fine, z[0] + fine)
        offshore = (nd.distance_transform_edt(wet) - nd.distance_transform_edt(~wet))[::2, ::2].astype('f4') * FINE
        level = lake['level']
        h = np.where(offshore > 0, np.minimum(h, level - np.clip(offshore * 0.12, 1.5, 14)), h)
        near = (offshore <= 0) & (offshore > -90)
        h = np.where(near, np.maximum(h, level + 0.5 - offshore * 0.02), h)
        sand = np.maximum(sand, np.where(np.abs(offshore + 5) < 45, 0.75, 0))
    return h, sand


def cutValleys(h, x, z):
    """The survey smears a dam into its valley, so cut the valley back to its real depth at the dam."""
    for dam in dams:
        line = np.array(dam['crest'])
        height = dam['height'] * 0.93  # the rest is foundation
        reach = 170 + height
        if line[:, 0].max() < x[0] - reach or line[:, 0].min() > x[-1] + reach or line[:, 1].max() < z[0] - reach or line[:, 1].min() > z[-1] + reach:
            continue
        gx, gz = np.meshgrid(x, z)
        best = np.full(gx.shape, np.inf)
        place, side = np.zeros(gx.shape), np.zeros(gx.shape)
        lengths = np.hypot(*np.diff(line, axis=0).T)
        total, start = lengths.sum(), 0
        for (ax, az), (bx, bz), length in zip(line, line[1:], lengths):
            dx, dz = (bx - ax) / length, (bz - az) / length
            t = (gx - ax) * dx + (gz - az) * dz
            held = np.clip(t, 0, length)
            away = np.hypot(gx - ax - dx * held, gz - az - dz * held)
            closer = away < best
            best = np.where(closer, away, best)
            place = np.where(closer, start + held, place)
            side = np.where(closer, (gx - ax) * dz - (gz - az) * dx, side)
            start += length
        share = place / total
        floor = dam['top'] - height * valley(dam['kind'], share)
        beyond = (share <= 0.001) | (share >= 0.999)  # past the ends, where the dam is keyed into the hill
        body = height * SPREAD[dam['kind']] + 25
        mixed = floor + (h - floor) * ease((best - body) / 130)
        down = (side <= 0) & ~beyond & (best < body + 130)
        up = (side > 0) & ~beyond & (best < 70)
        h = np.where(down | up, np.minimum(h, mixed), h)
        h = np.where(beyond & (best < 90), np.maximum(h, dam['top'] + 0.3 - np.maximum(0, best - 45) * 0.5), h)
    return h


def valley(kind, share):
    """How deep the valley is along a dam, from 0 at its ends to 1. Matches src/dams/build.js."""
    return np.clip(np.minimum(share, 1 - share) / FLANK[kind], 0, 1) ** 0.8


FLANK = {'arch': 0.46, 'gravity': 0.36, 'masonry': 0.3, 'earth': 0.25, 'barrage': 0.08, 'waterfall': 0.2}
SPREAD = {'arch': 0.15, 'gravity': 0.8, 'masonry': 0.8, 'earth': 2.2, 'barrage': 0.8, 'waterfall': 0.4}


def build(tile):
    a, b = tile
    margin = 24
    count = SPAN + sum(APRON) + margin * 2
    x = (a * SPAN - APRON[0] - margin + np.arange(count)) * STEP
    z = (b * SPAN - APRON[0] - margin + np.arange(count)) * STEP
    fine = np.arange(count * 2 - 1) * FINE
    raw = surveyed(x[0] + fine, z[0] + fine)
    # Satellites measured tree tops and roofs, so on gentle land take the lower heights around each point.
    bare = nd.gaussian_filter(nd.percentile_filter(raw, 25, size=7), 110 / FINE)
    sharp = nd.gaussian_filter(raw, 35 / FINE)
    mean = nd.uniform_filter(sharp, 41)
    rough = np.sqrt(np.maximum(0, nd.uniform_filter(sharp * sharp, 41) - mean * mean))
    rough = nd.gaussian_filter(rough, 8)
    h = (bare + (sharp - bare) * ease((rough - 10) / 30))[::2, ::2]
    # Coconut palms cover the coastal plain so closely that even the gaps read about 6 m too high.
    gaps = nd.gaussian_filter(nd.percentile_filter(raw[::2, ::2], 8, size=11), 3)
    plain = (1 - ease((rough[::2, ::2] - 4) / 4)) * (1 - ease((gaps - 8) / 20))
    gaps = gaps - 6 * ease(gaps / 9)
    h = h + (np.minimum(h, gaps) - h) * plain

    row, column = round((z[0] - allZ[0]) / STEP), round((x[0] - allX[0]) / STEP)
    if row < 0 or column < 0 or row + count > len(allZ) or column + count > len(allX):
        sea = nd.map_coordinates(toSea, np.meshgrid(row + np.arange(count), column + np.arange(count), indexing='ij'), order=1, mode='nearest')
    else:
        sea = toSea[row:row + count, column:column + count]
    slope = SEA_LEVEL + BEACH_SLOPE * sea
    land = np.minimum(h, slope + np.maximum(0, sea - BEACH_WIDTH) * 0.6)
    land = np.maximum(land, np.minimum(LOWEST_LAND, slope))
    for site in sites:  # landmarks are built on level ground
        distance = np.hypot(x[None, :] - site['x'], z[:, None] - site['z'])
        level = distance < site['radius'] + 60
        if level.any() and distance.min() < STEP:
            target = max(LOWEST_LAND, float(land[distance <= max(STEP, site['radius'])].mean()))
            land = np.where(sea > 0, target + (land - target) * ease((distance - site['radius'] - 60) / 200), land)
    h = np.where(sea > 0, land * flatShare(x, z), np.maximum(slope, DEEPEST))
    sand = np.clip((130 - sea) / 40, 0, 1) * (h < 6)
    h, sand = digLakes(h, sand, x, z)
    h = cutValleys(h, x, z)

    cut = slice(margin, count - margin)
    heights = np.round(h[cut, cut] * 10).astype('<i2')
    grains = np.round(sand[cut, cut] * 15).astype('u1')
    steps = np.diff(heights, axis=1, prepend=0).astype('<i2').view('u1').reshape(*heights.shape, 2)
    body = steps[..., 0].tobytes() + steps[..., 1].tobytes() + grains.tobytes()
    name = f'{a}_{b}'
    if heights.max() <= DEEPEST * 10 + 1:
        return name, None, 0
    data = gzip.compress(body, 9, mtime=0)
    (out / f'{name}.bin').write_bytes(data)

    # Cells steep or high enough for mountain driving and forest.
    size = SPAN // CELL
    wide = nd.maximum_filter(h, 33) - nd.minimum_filter(h, 33)
    start = margin + APRON[0] + CELL // 2
    pick = np.s_[start:start + SPAN:CELL, start:start + SPAN:CELL]
    high = (wide[pick] > 130) | (h[pick] > 450)
    bits = sum(1 << int(n) for n in np.flatnonzero(high.ravel()))
    return name, f'{bits:0{size * size // 4}x}' if bits else '', len(data)


for old in out.glob('*.bin'):
    old.unlink()
with futures.ThreadPoolExecutor(8) as pool:
    done = sorted(result for result in pool.map(build, sorted(wanted)) if result[1] is not None)
(ROOT / 'src/offroad/hills.json').write_text(json.dumps({name: bits for name, bits, _ in done}, indent=0) + '\n')
print(len(done), 'squares,', round(sum(size for *_, size in done) / 1e6, 1), 'MB')
