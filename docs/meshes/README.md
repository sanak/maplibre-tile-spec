# 3D buildings as MLT v2 meshes

This guide shows how to turn open 3D city models into MLT v2 tiles with a
[`Meshes`](../specification/v2.md#meshes) layer, and how to read those tiles in JavaScript.
It covers `CityGML` 2.0/3.0, `CityJSON` and glTF 2.0 (`.glb`/`.gltf`) input.

> MLT v2 is unstable. Tiles written today may need to be rebuilt when the format changes.

## What you get

`mlt convert` writes a directory of `z/x/y.mlt` tiles. Each tile has one layer in the `Meshes`
layout:

- One feature per building, bridge or tunnel (for glTF, per node that draws a mesh).
- An indexed triangle mesh per feature. `x` and `y` are in tile units, and `z` is the height
  above the building's ground in steps of `10^zStep` metres (1 cm by default). The layer's
  height mode is `relativeToGround`.
- A `part` value per triangle: `wall`, `roof`, `ground`, `window` or `door`.
- A `gml_id` property, plus the attributes of the source object.
- Lower zooms are simplified to the pixel. Small buildings become blocks, and at coarse zooms
  touching buildings under 40 m are merged into blocks with a `buildings` count.

[`rust/mlt/README.md`](../../rust/mlt/README.md#tiling-buildings) describes every rule and flag.

## 1. Build the tools

You need a Rust toolchain (`rustup`) and, to read the tiles in JavaScript, Node.js 20 or newer.

```bash
git clone https://github.com/maplibre/maplibre-tile-spec.git
cd maplibre-tile-spec/rust
cargo build --release -p mlt
# The binary is now at rust/target/release/mlt (mlt.exe on Windows).
```

The commands below run from `rust/` and call the binary as `mlt`. Put
`rust/target/release` on your `PATH`, or write `./target/release/mlt` instead.

## 2. Find a city model

[awesome-citygml](https://github.com/OloOcki/awesome-citygml) lists open 3D city models by
country. Good sources for a first try:

- **North Rhine-Westphalia, Germany:** LoD2 for the whole state, in 1 km `CityGML` tiles
  ([download](https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/)). The example
  below uses it.
- **Hamburg, Germany:** LoD2 `CityGML` for the whole city
  ([download](https://suche.transparenz.hamburg.de/dataset/3d-stadtmodell-lod2-de-hamburg2)).
- **Ingolstadt and TU Munich:** LoD3 `CityGML` with windows and doors
  ([Ingolstadt](https://github.com/savein/lod3-road-space-models/releases),
  [tum2twin](https://github.com/tum-gis/tum2twin)).
- **The Netherlands:** the [3D BAG](https://3dbag.nl/en/download) as `CityJSON`.

Check the licence of each dataset before you publish tiles made from it.

## 3. Download an example

Each NRW tile is named `LoD2_32_<east km>_<north km>_1_NW.gml`, after its corner in
ETRS89 / UTM zone 32N. This tile holds Cologne Cathedral (about 56 MB):

```bash
mkdir -p ../data/cologne
curl -o ../data/cologne/LoD2_32_356_5645_1_NW.gml \
  https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/LoD2_32_356_5645_1_NW.gml
```

On Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force ..\data\cologne | Out-Null
Invoke-WebRequest -OutFile ..\data\cologne\LoD2_32_356_5645_1_NW.gml `
  https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/LoD2_32_356_5645_1_NW.gml
```

To cover a larger area, download more tiles into the same directory. The full list is in
[`index.json`](https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/index.json).

## 4. Tile the model into MLT v2 meshes

```bash
mlt convert ../data/cologne ../data/cologne-tiles \
  --mlt-version 2 --min-zoom 13 --max-zoom 16 --layer buildings --verify
```

- The input can be one file or a directory. `mlt convert` reads every `.gml`, `.xml`,
  `.city.json`, `.glb` and `.gltf` file below it.
- The CRS comes from each file's `srsName` or `metadata.referenceSystem`. `--crs EPSG:25832`
  overrides it.
- `--max-zoom` holds the full detail. Each zoom below is simplified more.
- `--verify` decodes every tile again and fails if it does not match. Remove it for large runs.

Useful extra flags:

- `--flat-ground`: put each building on its lowest ground contact and clip geometry below
  `z = 0`. Use it for a renderer without a terrain model.
- `--lod 2`: read only one LoD, when a file has more than one.
- `--fix-mislabelled-crs`: read a file whose `srsName` is wrong in the CRS of the other files.
- `--z-step -1`: store heights in 10 cm steps instead of 1 cm, for smaller tiles.

## 5. Pack the tiles into one PMTiles archive

```bash
cargo run --release -p mlt --example dir_to_pmtiles -- ../data/cologne-tiles ../data/cologne.pmtiles
```

The archive gets its zooms, bounds and `vector_layers` from the tiles. Serve it with any static
file server that supports HTTP range requests.

To look at one tile in the terminal:

```bash
mlt ui ../data/cologne-tiles/16
```

## 6. Read the meshes in JavaScript

Build the TypeScript decoder of this repository:

```bash
cd ../ts
npm ci
npm run build
```

Then decode a tile with `@maplibre/mlt` (Node.js example):

```ts
import { readFile } from "node:fs/promises";
import { columnValue, decodeTileColumns, featureGeometry, mValueSlice, toElevation } from "@maplibre/mlt";

const bytes = new Uint8Array(await readFile("../data/cologne-tiles/16/34034/21956.mlt"));

for (const layer of decodeTileColumns(bytes).layers) {
    const { zStep = 0, dimension } = layer.geometry;
    const gmlId = layer.properties.find((p) => p.name === "gml_id");
    const part = layer.triangleValues.find((m) => m.name === "part");

    for (let i = 0; i < layer.featureCount; i++) {
        const mesh = featureGeometry(layer, i);
        if (mesh.kind !== "mesh") continue;

        // x, y and z of each vertex; x and y in 0..extent, z in zStep units above the ground.
        const vertexCount = mesh.vertices.length / dimension;
        const topMetres = Math.max(
            ...Array.from({ length: vertexCount }, (_, v) => toElevation(mesh.vertices[v * dimension + 2], zStep)),
        );
        // Three vertex indices per triangle, counted from the feature's first vertex.
        const triangleCount = mesh.triangles.length / 3;
        const parts = part === undefined ? null : mValueSlice(layer, part, i);

        console.log(gmlId && columnValue(gmlId, i), { vertexCount, triangleCount, topMetres, parts });
    }
}
```

To turn tile coordinates into longitude and latitude, use the tile's `z/x/y` and the layer
`extent`, as for any Web Mercator vector tile.

## glTF input

A glTF file names no CRS and no position on the earth, so you tell `mlt convert` where it
lies:

- `--crs <CRS>` (required): the CRS of the positions, such as `EPSG:25832`.
- `--origin x,y[,z]`: a point in that CRS, added to every position. Use it for a model in
  local metres. Leave it out when the model already uses CRS coordinates.
- `--up-axis z`: the model is `+Z` up. glTF defines `+Y` up, but some exports keep the axes of
  their CRS. The default is `y`.

Example: a model of Cologne Cathedral in local metres, `+Y` up, with its origin at the centre
of the building (about E 356551, N 5645281 in EPSG:25832):

```bash
mlt convert cathedral.glb ../data/cathedral-tiles \
  --mlt-version 2 --min-zoom 14 --max-zoom 17 --layer landmarks \
  --crs EPSG:25832 --origin 356551,5645281
```

How a glTF file is read:

- Each node of the default scene that draws a mesh becomes one feature, with the node's
  transform applied. Its `gml_id` is the node name, or else the mesh name. The node's
  `extras` object becomes the feature's properties.
- Split a large model into one node per building (for example in Blender with
  *Separate → By Loose Parts*), so that each building can be placed in its own tile.
- The `part` of a triangle comes from its material name when the name is a `CityGML`
  surface type such as `RoofSurface`, or contains `roof`, `wall`, `ground`, `window` or `door`.
  Materials named `ClosureSurface` and similar are left out. Otherwise the part comes from
  the direction the triangle faces.
- Heights are measured from the feature's ground: its `ground` triangles below the centre, or
  else its lowest vertex. So the `z` of `--origin` changes nothing in the tiles.
- Triangles, triangle strips and triangle fans are read. Quantized positions
  (`KHR_mesh_quantization`) work. Compressed meshes (`KHR_draco_mesh_compression`,
  `EXT_meshopt_compression`) do not: export the model without compression first.
- Buffers can be in the GLB file, in `data:` URIs or in files next to the `.gltf`.
