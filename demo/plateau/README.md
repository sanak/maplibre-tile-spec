# PLATEAU Central Tokyo in MLT v2 Meshes

A demo of the MapLibre Tile (MLT) v2 `Meshes` layer: the 3D buildings of three central
Tokyo wards (Chiyoda, Chuo and Minato) from Project PLATEAU, tiled by `mlt convert` and
drawn by the `mesh` layer of a MapLibre GL JS preview build on a light basemap.

The buildings are lit by a sun that casts shadows onto the map and onto each other, in
daylight by default or in evening light with the Sunset switch. The map is flat: no terrain.

- Tiles: the `plateau-tokyo-3-wards-immersive` release of this fork (`.pmtiles`, `manifest.json`, `SHA256SUMS`)

This lives on the `plateau-demo-immersive` branch of a personal fork and is not part of upstream.
It is the `plateau-demo` branch moved onto the renderer of the
[Immersive 3D Maps for MapLibre](https://immersive-demo-rus-g4btb3bfc6e9ctcz.a01.azurefd.net/demo/immersive-map-preview/)
community preview by Rohde & Schwarz, in place of three.js:

- The viewer loads the preview's MapLibre GL JS build from `viewer/public/vendor`, unchanged; its
  [README](viewer/public/vendor/README.md) names the proposals it carries and their licences.
  Shadows, ambient light and fog are properties of the style's `light` and `sky` there.
- That build decodes the MLT v2 wire format of
  [thurnbauermatthi/maplibre-tile-spec `ts-decoder-optimized`](https://github.com/thurnbauermatthi/maplibre-tile-spec/tree/ts-decoder-optimized),
  not of upstream `main`, so this branch starts from that branch's commit `74fd92b6` and its
  `rust/` converts the tiles.

## Data and attribution

Building data:

> 「3D都市モデル(Project PLATEAU)千代田区・中央区・港区(2025年度)」(国土交通省)を加工して作成
> (加工内容: mlt convert による MLT v2 メッシュタイル化と簡略化)

The source is the PLATEAU 2025 CityGML (standard product specification v5, CityGML 2.0,
EPSG:6697), used under the [PLATEAU Site Policy, "3. 著作権について"](https://www.mlit.go.jp/plateau/site-policy/),
which allows use including commercial use, with attribution and a note of the changes made.
Only `udx/bldg/*.gml` is used, at up to LOD2.0. Textures, bridges, vegetation, city furniture
and LOD4 interiors are left out.

The viewer also shows:

- Basemap: [OpenFreeMap](https://openfreemap.org) Positron, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL)

## Reproduce the tiles

Needs: Rust (stable), Python 3, `curl`, `unzip`, `shasum`, and [go-pmtiles](https://github.com/protomaps/go-pmtiles)
(`pmtiles` on `PATH`). The zips take about 6 GB and the work directory a few GB more.

```bash
export PLATEAU_WORK=$HOME/plateau-work   # outside the repository; the default
demo/plateau/convert.sh all
```

`all` runs these stages, each of which can also run alone:

| Stage | What it does |
|---|---|
| `fetch` | Downloads each zip in `sources.tsv` to `$PLATEAU_WORK/zips` unless present, and checks its SHA256. An empty SHA256 column is filled in on the first download. |
| `extract` | Unzips `udx/bldg/*.gml` only, prefixing each file with its ward code. |
| `dedup` | Ward files share the third-level mesh cells on ward borders, so a building can appear twice. Keeps the first `core:cityObjectMember` of each `gml:id` in ward order and drops the rest. |
| `tile` | Builds `mlt` from this checkout's `rust/` (the `ts-decoder-optimized` converter) and runs `mlt convert <gml> <tiles> --mlt-version 2 --min-zoom 11 --max-zoom 16 --layer plateau --verify --flat-ground`. |
| `pack` | `mlt convert` cannot write a tile directory into a `.pmtiles` yet, so the tiles go into an MBTiles (`tools/dir2mbtiles.py`, bytes unchanged) and `pmtiles convert` turns that into `plateau-tokyo-3-wards.pmtiles`. |
| `manifest` | Writes `manifest.json` (converter commit, sources and their SHA256, counts, PMTiles SHA256) and `SHA256SUMS` to `$PLATEAU_WORK/out`. |

`PLATEAU_WARDS=13101` limits every stage to Chiyoda, which is quick and a good first run.

`--flat-ground` places each building on its lowest ground contact and clips what lies
below `z = 0`, because the viewer draws on a flat map and casts shadows onto the `z = 0`
plane. Standing buildings on terrain would need a conversion without it.

MLT v2 still changes in breaking ways, so the tiles must come from the converter whose wire
format the vendored build decodes. `manifest.json` records the commit that converted them,
and the Pages workflow fails if `rust/` changed since. Tiles from upstream `main` or the
`plateau-demo` release fail in the vendored build with `v2 xyz`.

Tests: `bash demo/plateau/tests/convert_test.sh` and
`python3 -I -m unittest discover -s demo/plateau/tests`.

## Run the viewer locally

```bash
cd demo/plateau/viewer
npm ci
ln -s "$PLATEAU_WORK/out/plateau-tokyo-3-wards.pmtiles" "$PLATEAU_WORK/out/manifest.json" public/
npm run dev
```

`npm test` runs the unit tests, `npm run lint` checks the code style. The `maplibre-gl`
dev dependency only supplies TypeScript types; the map itself runs on the vendored build.
"Open a local .pmtiles file" in the panel reads an MLT `Meshes` PMTiles in the browser, if
the vendored build can decode its tiles.

## Publish

1. Convert, then upload `plateau-tokyo-3-wards.pmtiles`, `manifest.json` and `SHA256SUMS`
   to the `plateau-tokyo-3-wards-immersive` release.
2. `.github/workflows/plateau-demo-pages.yml` builds the viewer, downloads the
   release files, checks their SHA256 and the converter commit, and deploys to Pages.
   GitHub release assets do not allow cross-origin reads, so the archive is served from the
   Pages site itself and read with Range Requests.

A repository has one Pages site, so deploying this branch replaces the `plateau-demo` viewer
there, and the `github-pages` environment must allow this branch first.

Viewer or README changes need no new conversion. When a rebase changes `rust/`, convert
again and replace the release files.

## License

The code is licensed under MIT OR Apache-2.0, as upstream. The data keeps the terms above.
