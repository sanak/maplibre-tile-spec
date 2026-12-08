#!/usr/bin/env bash
# Convert PLATEAU 2025 CityGML of Chiyoda, Chuo and Minato into MLT v2 Meshes PMTiles.
#
# Usage: convert.sh <stage>
# Stages, in order: fetch | extract | dedup | tile | pack | manifest, or all of them with: all
#
# Environment:
#   PLATEAU_WORK     work directory outside the repository (default: $HOME/plateau-work)
#   PLATEAU_SOURCES  the sources table (default: sources.tsv beside this script)
#   PLATEAU_WARDS    ward codes to process, space separated (default: every ward in the table)
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=${PLATEAU_WORK:-$HOME/plateau-work}
sources=${PLATEAU_SOURCES:-$here/sources.tsv}
repo=$(cd "$here/../.." && pwd)
mlt="$repo/rust/target/release/mlt"
name=plateau-tokyo-3-wards
convert_args=(--mlt-version 2 --min-zoom 11 --max-zoom 16 --layer plateau --verify --flat-ground)
attribution='「3D都市モデル(Project PLATEAU)千代田区・中央区・港区(2025年度)」(国土交通省)を加工して作成(加工内容: mlt convert による MLT v2 メッシュタイル化と簡略化)'

usage() {
  sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

# Prints "code<TAB>url<TAB>sha256" for each selected ward, in table order.
wards() {
  awk -F'\t' -v want="${PLATEAU_WARDS:-}" '
    BEGIN { n = split(want, w, " "); for (i = 1; i <= n; i++) sel[w[i]] = 1 }
    NR > 1 && $1 != "" && (n == 0 || ($1 in sel)) { print $1 "\t" $3 "\t" $4 }
  ' "$sources"
}

sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }

# Writes `sum` into the sha256 column of ward `code` in the sources table.
record_sha256() {
  local code=$1 sum=$2 tmp
  tmp=$(mktemp)
  awk -F'\t' -v OFS='\t' -v code="$code" -v sum="$sum" \
    'NR > 1 && $1 == code { $4 = sum } { print }' "$sources" >"$tmp"
  mv "$tmp" "$sources"
}

fetch() {
  mkdir -p "$work/zips"
  local code url want zip got
  while IFS=$'\t' read -r code url want; do
    zip="$work/zips/$(basename "$url")"
    if [ ! -f "$zip" ]; then
      echo "fetch: downloading $url"
      curl -fsSL --retry 3 -o "$zip.part" "$url"
      mv "$zip.part" "$zip"
    fi
    got=$(sha256_of "$zip")
    if [ -z "$want" ]; then
      echo "fetch: $code SHA256 $got (recorded in $(basename "$sources"))"
      record_sha256 "$code" "$got"
    elif [ "$got" != "$want" ]; then
      echo "fetch: $code SHA256 mismatch: expected $want, got $got ($zip)" >&2
      exit 1
    else
      echo "fetch: $code SHA256 OK"
    fi
  done < <(wards)
}

extract() {
  rm -rf "$work/gml-raw"
  mkdir -p "$work/gml-raw"
  local code url want zip tmp f
  while IFS=$'\t' read -r code url want; do
    zip="$work/zips/$(basename "$url")"
    tmp=$(mktemp -d)
    unzip -q -j "$zip" 'udx/bldg/*.gml' -d "$tmp"
    for f in "$tmp"/*.gml; do
      mv "$f" "$work/gml-raw/${code}_$(basename "$f")"
    done
    rm -rf "$tmp"
    echo "extract: $code $(ls "$work/gml-raw" | grep -c "^${code}_") file(s)"
  done < <(wards)
}

dedup() {
  rm -rf "$work/gml"
  python3 -I "$here/tools/dedup_gml.py" "$work/gml-raw" "$work/gml" | tee "$work/dedup.json"
}

tile() {
  cargo build --release -p mlt --manifest-path "$repo/rust/Cargo.toml"
  rm -rf "$work/tiles"
  "$mlt" convert "$work/gml" "$work/tiles" "${convert_args[@]}"
}

pack() {
  mkdir -p "$work/out"
  local pmtiles="$work/out/$name.pmtiles" mbtiles="$work/$name.mbtiles"
  rm -rf "$pmtiles"
  # A tile directory input makes mlt convert write a directory, even under a .pmtiles name.
  if "$mlt" convert "$work/tiles" "$pmtiles" --mlt-version 2 >/dev/null 2>&1 && [ -f "$pmtiles" ]; then
    echo "pack: wrote $pmtiles with mlt convert"
    return
  fi
  rm -rf "$pmtiles"
  echo "pack: mlt convert cannot write a tile directory to .pmtiles; going through MBTiles"
  python3 -I "$here/tools/dir2mbtiles.py" "$work/tiles" "$mbtiles" \
    --name "$name" --attribution "$attribution" \
    --description "PLATEAU 2025 buildings of Chiyoda, Chuo and Minato as MLT v2 Meshes"
  pmtiles convert "$mbtiles" "$pmtiles"
}

manifest() {
  if ! git -C "$repo" diff --quiet HEAD -- rust/; then
    echo "manifest: rust/ has uncommitted changes, so no commit names the converter" >&2
    exit 1
  fi
  local out="$work/out" pmtiles="$name.pmtiles"
  python3 -I - "$sources" "$work/dedup.json" "$work/tiles" "$out/$pmtiles" "$(git -C "$repo" rev-parse HEAD)" \
    "${convert_args[*]}" "${PLATEAU_WARDS:-}" >"$out/manifest.json" <<'PY'
import hashlib, json, sys
from pathlib import Path
sources, dedup, tiles, pmtiles, commit, args, wards = sys.argv[1:]
want = set(wards.split())
rows = [line.rstrip("\n").split("\t") for line in open(sources, encoding="utf-8")][1:]
counts = json.loads(Path(dedup).read_text())
digest = hashlib.sha256()
with open(pmtiles, "rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        digest.update(chunk)
json.dump({
    "name": Path(pmtiles).stem,
    "convert_commit": commit,
    "convert_args": args,
    "sources": [{"ward_code": r[0], "url": r[2], "sha256": r[3]} for r in rows if r[0] and (not want or r[0] in want)],
    "counts": {"buildings": counts["buildings"], "duplicates_dropped": counts["duplicates"],
               "tiles": sum(1 for _ in Path(tiles).glob("*/*/*.mlt"))},
    "pmtiles": {"file": Path(pmtiles).name, "bytes": Path(pmtiles).stat().st_size, "sha256": digest.hexdigest()},
}, sys.stdout, ensure_ascii=False, indent=2)
print()
PY
  (cd "$out" && shasum -a 256 "$pmtiles" manifest.json >SHA256SUMS)
  cat "$out/manifest.json"
}

case "${1:-}" in
  fetch) fetch ;;
  extract) extract ;;
  dedup) dedup ;;
  tile) tile ;;
  pack) pack ;;
  manifest) manifest ;;
  # Not chained with &&: bash ignores set -e inside a function called from an && list.
  all) fetch; extract; dedup; tile; pack; manifest ;;
  *) usage ;;
esac
