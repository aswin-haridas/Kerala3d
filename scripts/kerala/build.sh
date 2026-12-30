#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
cache="${KERALA_CACHE:-$PWD/.kerala-cache}"
mkdir -p "$cache"
exec 9>"$cache/generator.lock"
flock -n 9 || exit 0
src="${1:-$cache/south.osm.pbf}"
if [[ ! -s "$src" ]]; then
  url=https://download.geofabrik.de/asia/india/southern-zone/southern-zone-latest.osm.pbf
  curl -fL --retry 4 -C - "$url" -o "$src.part"
  mv "$src.part" "$src"
fi
hash=$(sha256sum "$src" | cut -d' ' -f1)
dir="$cache/$hash"
mkdir -p "$dir"
if [[ ! -s "$dir/state.osm.pbf" ]]; then
  osmium tags-filter "$src" 'r/ISO3166-2=IN-KL' -O -o "$dir/border.osm.pbf"
  osmium export "$dir/border.osm.pbf" --geometry-types=polygon -O -o "$dir/areas.geojson"
  python3 - "$dir" <<'PY'
import json,sys,pathlib
d=pathlib.Path(sys.argv[1])
areas=json.loads((d/'areas.geojson').read_text())['features']
state,=[a for a in areas if a['properties'].get('ISO3166-2')=='IN-KL']
(d/'state.geojson').write_text(json.dumps(state))
PY
  osmium extract -p "$dir/state.geojson" -s complete_ways "$src" -O -o "$dir/temp.osm.pbf"
  mv "$dir/temp.osm.pbf" "$dir/state.osm.pbf"
fi
osmium tags-filter "$dir/state.osm.pbf" w/highway wr/building -O -o "$dir/features.osm.pbf"
osmium export --geometry-types=linestring,polygon "$dir/features.osm.pbf" -f geojsonseq -u type_id |
  python3 scripts/kerala/pack.py "$hash" "$dir"
