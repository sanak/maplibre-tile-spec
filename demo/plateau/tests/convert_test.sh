#!/usr/bin/env bash
# Tests for convert.sh fetch and extract, on a tiny synthetic zip.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
convert="$here/../convert.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

# A zip shaped like a PLATEAU one: buildings, bridges and roads.
mkdir -p "$tmp/src/udx/bldg" "$tmp/src/udx/brid" "$tmp/src/udx/tran"
echo '<bldg/>' >"$tmp/src/udx/bldg/53394611_bldg_6697_op.gml"
echo '<brid/>' >"$tmp/src/udx/brid/53394611_brid_6697_op.gml"
echo '<tran/>' >"$tmp/src/udx/tran/x.gml"
(cd "$tmp/src" && zip -qr ../99999_test-ku_pref_2025_citygml_1_op.zip udx)
zip_path="$tmp/99999_test-ku_pref_2025_citygml_1_op.zip"
sum=$(shasum -a 256 "$zip_path" | cut -d' ' -f1)

write_sources() { # $1 = sha256 column
  printf 'ward_code\tward_name\turl\tsha256\n99999\ttest\tfile://%s\t%s\n' "$zip_path" "$1" >"$tmp/sources.tsv"
}

run() { PLATEAU_WORK="$tmp/work" PLATEAU_SOURCES="$tmp/sources.tsv" PLATEAU_WARDS=99999 "$convert" "$@"; }

# fetch with the right sum
write_sources "$sum"
run fetch >/dev/null || fail "fetch with the right SHA256 failed"
[ -f "$tmp/work/zips/99999_test-ku_pref_2025_citygml_1_op.zip" ] || fail "fetch did not place the zip"

# fetch with a wrong sum
rm -rf "$tmp/work"
# Change the last digit, whatever it is: the zip (and so its sum) changes with file times.
last=${sum: -1}
write_sources "${sum%?}$([ "$last" = 0 ] && echo 1 || echo 0)"
if out=$(run fetch 2>&1); then fail "fetch with a wrong SHA256 succeeded"; fi
grep -q 'SHA256 mismatch' <<<"$out" || fail "no 'SHA256 mismatch' in: $out"

# fetch with an empty sum writes it back
rm -rf "$tmp/work"
write_sources ""
run fetch >/dev/null || fail "fetch with an empty SHA256 failed"
grep -q "$sum" "$tmp/sources.tsv" || fail "fetch did not write the SHA256 back"

# extract keeps only buildings, prefixed by ward code
run extract >/dev/null || fail "extract failed"
got=$(ls "$tmp/work/gml-raw")
[ "$got" = "99999_53394611_bldg_6697_op.gml" ] || fail "extract gave: $got"

# all stops at the first failing command inside a stage: a corrupt zip fails unzip in
# extract, so dedup (python3) and tile (cargo) must not run
rm -rf "$tmp/work"
echo 'not a zip' >"$zip_path"
write_sources "$(shasum -a 256 "$zip_path" | cut -d' ' -f1)"
mkdir -p "$tmp/bin"
for tool in python3 cargo; do
  printf '#!/bin/sh\ntouch "%s/ran-%s"\nexit 1\n' "$tmp" "$tool" >"$tmp/bin/$tool"
  chmod +x "$tmp/bin/$tool"
done
if PATH="$tmp/bin:$PATH" run all >/dev/null 2>&1; then fail "all succeeded with a corrupt zip"; fi
for tool in python3 cargo; do
  [ ! -e "$tmp/ran-$tool" ] || fail "all ran $tool after extract failed"
done

echo PASS
