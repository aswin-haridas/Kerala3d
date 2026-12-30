import collections
import gzip
import json
import math
import pathlib
import shutil
import sys

SIZE = 1040
WIDTH = dict(motorway=9, trunk=8, primary=7, secondary=6.5, tertiary=6,
             unclassified=4.8, residential=4.5, living_street=4, service=3.6,
             road=4, track=3, **{k + '_link': 5 for k in
                                 ('motorway', 'trunk', 'primary', 'secondary', 'tertiary')})
CENTRES = {
    'Thiruvananthapuram': (8.49, 76.95), 'Kollam': (8.89, 76.59),
    'Pathanamthitta': (9.265, 76.787), 'Alappuzha': (9.495, 76.33),
    'Kottayam': (9.59, 76.52), 'Painavu': (9.85, 76.95),
    'Kochi': (9.97, 76.285), 'Thrissur': (10.525, 76.215),
    'Palakkad': (10.775, 76.65), 'Malappuram': (11.05, 76.07),
    'Kozhikode': (11.255, 75.78), 'Kalpetta': (11.61, 76.08),
    'Kannur': (11.87, 75.37), 'Kasaragod': (12.50, 74.99),
}
LON = 111320 * math.cos(math.radians(10.0795))


def point(p):
    return (round(((p[0] - 76.342) * LON + 176.77) * 10),
            round(((10.0795 - p[1]) * 110600 - 49.49) * 10))


def key(x, z):
    return x // (10 * SIZE), z // (10 * SIZE)


def number(value, default):
    try:
        x = float(value)
        return x if math.isfinite(x) and x > 0 else default
    except (TypeError, ValueError):
        return default


def pack(digest, cache):
    tmp = cache / 'cells'
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir()
    cells = set()
    files = collections.OrderedDict()
    destinations = {name: point((lon, lat)) for name, (lat, lon) in CENTRES.items()}
    poses = {}
    counts = collections.Counter()

    def emit(cell, record):
        cells.add(cell)
        file = files.pop(cell, None)
        if file is None:
            if len(files) >= 128:
                files.popitem(last=False)[1].close()
            file = (tmp / ('%d_%d' % cell)).open('a')
        files[cell] = file
        file.write(json.dumps(record, separators=(',', ':')) + '\n')

    for line in sys.stdin.buffer:
        item = json.loads(line.lstrip(b'\x1e'))
        props, geom = item['properties'], item['geometry']
        coords = geom['coordinates']
        kind = props.get('highway')
        if geom['type'] == 'LineString' and kind in WIDTH and props.get('area') != 'yes':
            if props.get('motor_vehicle') == 'no' or props.get('access') in ('private', 'no'):
                continue
            w = round(10 * min(22, max(2, number(props.get('width'), WIDTH[kind]))))
            previous = None
            path = []
            a, b = point(coords[0])
            for p in coords[1:]:
                c, d = point(p)
                if (a, b) == (c, d):
                    continue
                x, z = (a+c)//2, (b+d)//2
                cell = key(x, z)
                if cell != previous:
                    if path:
                        emit(previous, [w, *path])
                    previous = cell
                    path = [a, b]
                path.extend((c, d))
                counts['segments'] += 1
                if w >= 55 and math.hypot(c-a, d-b) >= 120 and props.get('tunnel') != 'yes':
                    for name, (u, v) in destinations.items():
                        if abs(x-u) > 40000 or abs(z-v) > 40000:
                            continue
                        dist = (x-u)**2 + (z-v)**2
                        if name not in poses or dist < poses[name][0]:
                            sign = -1 if props.get('oneway') == '-1' else 1
                            poses[name] = (dist, [x/10, z/10, round(math.atan2(sign*(c-a), sign*(d-b)), 5)])
                a, b = c, d
            if path:
                emit(previous, [w, *path])
        elif props.get('building') not in (None, 'no') and geom['type'] in ('Polygon', 'MultiPolygon'):
            h = number(props.get('height'), 3.2 * number(props.get('building:levels'), 1) + 0.6)
            for polygon in coords if geom['type'] == 'MultiPolygon' else [coords]:
                rings = []
                for ring in polygon:
                    pts = [point(p) for p in ring[:-1]]
                    if len(set(pts)) >= 3:
                        rings.append([n for pair in pts for n in pair])
                if rings:
                    emit(key(*rings[0][:2]), [-round(min(300, max(2, h))*10), *rings])
                    counts['footprints'] += 1
    for f in files.values():
        f.close()
    if set(poses) != set(CENTRES) or not counts['footprints']:
        raise ValueError(f'Incomplete extract: {counts}, missing {set(CENTRES)-set(poses)}')
    out = pathlib.Path('public/kerala')
    out.mkdir(exist_ok=True)
    groups = collections.defaultdict(list)
    for i, j in sorted(cells):
        groups[i//4, j//4].append('%d_%d' % (i, j))
    keys = []
    for group, members in sorted(groups.items()):
        name = '%d_%d' % group
        keys.append(name)
        body = b'{' + b','.join(b'"'+k.encode()+b'":[' + b','.join((tmp/k).read_bytes().splitlines()) + b']' for k in members) + b'}'
        part = out / (name+'.tmp')
        part.write_bytes(gzip.compress(body, compresslevel=6, mtime=0))
        part.replace(out / (name+'.bin'))
    valid = set(keys)
    for old in out.glob('*.bin'):
        if old.stem not in valid:
            old.unlink()
    info = dict(sourceSHA256=digest, cellSize=SIZE, counts=dict(counts), cells=len(cells),
                groups=keys, starts={k: poses[k][1] for k in CENTRES})
    pathlib.Path('src/world/kerala.json').write_text(json.dumps(info, indent=2)+'\n')
    print(counts, len(cells), 'cells in', len(keys), 'packs')


if __name__ == '__main__':
    pack(sys.argv[1], pathlib.Path(sys.argv[2]))
