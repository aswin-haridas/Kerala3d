"""What the scripts that place dams and sights share: map positions and the mapped roads."""
import gzip
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
LANES = 35  # decimetres: the narrowest road worth arriving on


def world(lon, lat):
    return (lon - 76.342) * 111320 * math.cos(math.radians(10.0795)) + 176.77, (10.0795 - lat) * 110600 - 49.49


def roads_near(x, z, reach=1500):
    """Pieces of mapped road as arrays of [x, z, u, v]."""
    found = []
    span = 4160
    for i in range(int((x - reach) // span), int((x + reach) // span) + 1):
        for j in range(int((z - reach) // span), int((z + reach) // span) + 1):
            path = ROOT / f'public/kerala/{i}_{j}.bin'
            if not path.exists():
                continue
            for records in json.loads(gzip.decompress(path.read_bytes())).values():
                for width, *line in records:
                    if width >= LANES:
                        points = np.array(line, 'f8').reshape(-1, 2) / 10
                        found.append(np.concatenate([points[:-1], points[1:]], 1))
    return np.concatenate(found) if found else np.zeros((0, 4))
