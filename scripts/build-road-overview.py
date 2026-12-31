"""Packs every main road of the state into one small file, public/kerala/roads.bin, for the full map.

Usage: python scripts/build-road-overview.py   (after the Kerala packs are built)
"""
import gzip
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

FOLDER = Path(__file__).resolve().parent.parent / 'public/kerala'
MAIN = 60  # decimetres wide
DETAIL = 25  # metres a road may stray
GRID = 4  # metres, as in src/navigation/roadPainter.js


def join(lines):
    """Joins pieces that meet end to end."""
    ends = {}
    for line in lines:
        points = [tuple(line[i:i + 2]) for i in range(0, len(line), 2)]
        for _ in range(2):
            while (other := ends.get(points[-1])) is not None and len(points) > 1:
                ends.pop(other[0], None)
                ends.pop(other[-1], None)
                points += (other if other[0] == points[-1] else other[::-1])[1:]
            points.reverse()
        ends[points[0]] = ends[points[-1]] = points
    return {id(points): points for points in ends.values()}.values()


def thin(points):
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


lines = defaultdict(list)
for path in sorted(FOLDER.glob('*_*.bin')):
    for records in json.loads(gzip.decompress(path.read_bytes())).values():
        for width, *line in records:
            if width >= MAIN:
                lines[width].append(line)
packed = []
for width in sorted(lines):
    for points in join(lines[width]):
        steps = np.diff((thin(np.array(points, 'f8') / 10) / GRID).round().astype(int), axis=0, prepend=[[0, 0]])
        packed.append([width, *steps.ravel().tolist()])
data = gzip.compress(json.dumps(packed, separators=(',', ':')).encode(), 9, mtime=0)
(FOLDER / 'roads.bin').write_bytes(data)
print(len(packed), 'roads,', round(len(data) / 1000), 'KB')
