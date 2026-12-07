import { decodeTileColumns, toElevation } from "@maplibre/mlt-wasm";

export interface TileKey {
  z: number;
  x: number;
  y: number;
}

export interface MeshPart {
  /** Three floats per vertex: metres east, north and up of the tile's north-west corner. */
  positions: Float32Array;
  /** Three per triangle, into this part's vertices. */
  indices: Uint32Array;
  /** The feature of each vertex, an index into `featureCenters`. */
  featureOfVertex: Uint32Array;
  triangleCount: number;
}

export interface TileMeshes {
  key: TileKey;
  mesh: MeshPart;
  /** [lng, lat] per feature: the centre of its (x, y) bounding box, where its ground height applies. */
  featureCenters: Float64Array;
  /** Metres per tile unit at the latitude of the tile centre. */
  metresPerUnit: number;
}

const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137;

function tileLatitude(z: number, y: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z)));
}

/**
 * The vertices and triangles of every v2 `Meshes` layer of a tile, in metres east, north and
 * up of the tile corner. Flipping tile y (south) to north makes the frame right-handed, so
 * the wire's counter-clockwise-in-(east, north, up) triangles face out as three.js expects.
 */
export function buildTileMeshes(data: Uint8Array, key: TileKey): TileMeshes {
  const n = 2 ** key.z;
  const layers = decodeTileColumns(data).layers.filter(
    (l) => l.geometry.layout === "meshes" && l.geometry.dimension === 3,
  );
  const extent = layers[0]?.extent ?? 4096;
  const latCentre = tileLatitude(key.z, key.y + 0.5);
  const metresPerUnit =
    (EARTH_CIRCUMFERENCE * Math.cos(latCentre)) / n / extent;

  let vertexCount = 0;
  let indexCount = 0;
  let featureCount = 0;
  for (const l of layers) {
    vertexCount += l.geometry.vertices.length / 3;
    indexCount += l.geometry.indexBuffer?.length ?? 0;
    featureCount += l.featureCount;
  }
  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(indexCount);
  const featureOfVertex = new Uint32Array(vertexCount);
  const featureCenters = new Float64Array(featureCount * 2);

  let vBase = 0;
  let iBase = 0;
  let fBase = 0;
  for (const layer of layers) {
    const g = layer.geometry;
    if (g.dimension !== 3) continue;
    const unit = (EARTH_CIRCUMFERENCE * Math.cos(latCentre)) / n / layer.extent;
    const v = g.vertices;
    const count = v.length / 3;
    for (let i = 0; i < count; i++) {
      positions[(vBase + i) * 3] = v[i * 3] * unit;
      positions[(vBase + i) * 3 + 1] = -v[i * 3 + 1] * unit;
      positions[(vBase + i) * 3 + 2] = toElevation(v[i * 3 + 2], g.zStep);
    }
    const index = g.indexBuffer ?? new Uint32Array(0);
    for (let i = 0; i < index.length; i++)
      indices[iBase + i] = index[i] + vBase;

    const offsets = g.geometryOffsets;
    for (let f = 0; f < layer.featureCount; f++) {
      const start = offsets ? offsets[f] : 0;
      const end = offsets ? offsets[f + 1] : count;
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let i = start; i < end; i++) {
        featureOfVertex[vBase + i] = fBase + f;
        minX = Math.min(minX, v[i * 3]);
        maxX = Math.max(maxX, v[i * 3]);
        minY = Math.min(minY, v[i * 3 + 1]);
        maxY = Math.max(maxY, v[i * 3 + 1]);
      }
      const tx = key.x + (minX + maxX) / 2 / layer.extent;
      const ty = key.y + (minY + maxY) / 2 / layer.extent;
      featureCenters[(fBase + f) * 2] = (tx / n) * 360 - 180;
      featureCenters[(fBase + f) * 2 + 1] =
        (tileLatitude(key.z, ty) * 180) / Math.PI;
    }
    vBase += count;
    iBase += index.length;
    fBase += layer.featureCount;
  }

  return {
    key,
    mesh: {
      positions,
      indices,
      featureOfVertex,
      triangleCount: indexCount / 3,
    },
    featureCenters,
    metresPerUnit,
  };
}

/** Writes each vertex's ground height from its feature's elevation; unknown ones are 0. */
export function fillGroundOffsets(
  featureOfVertex: Uint32Array,
  elevations: ArrayLike<number | null>,
  out: Float32Array,
): void {
  for (let i = 0; i < featureOfVertex.length; i++) {
    out[i] = elevations[featureOfVertex[i]] ?? 0;
  }
}
