import { decodeTileColumns, toElevation } from "@maplibre/mlt-wasm";
import type { TileArchive } from "./archive";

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
  triangleCount: number;
}

export interface TileMeshes {
  key: TileKey;
  mesh: MeshPart;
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
  for (const l of layers) {
    vertexCount += l.geometry.vertices.length / 3;
    indexCount += l.geometry.indexBuffer?.length ?? 0;
  }
  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(indexCount);

  let vBase = 0;
  let iBase = 0;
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

    vBase += count;
    iBase += index.length;
  }

  return {
    key,
    mesh: {
      positions,
      indices,
      triangleCount: indexCount / 3,
    },
    metresPerUnit,
  };
}

function tileAt(lng: number, lat: number, z: number): TileKey {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  const clamp = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  return {
    z,
    x: clamp(((lng + 180) / 360) * n),
    y: clamp(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n),
  };
}

/**
 * Whether the tiles at the centre of the archive, at its lowest and highest zoom, hold any
 * mesh triangles: a check before showing a file that may be a PMTiles of something else.
 */
export async function archiveHasMeshes(archive: TileArchive): Promise<boolean> {
  const [w, s, e, n] = archive.bounds;
  for (const z of new Set([archive.minZoom, archive.maxZoom])) {
    const key = tileAt((w + e) / 2, (s + n) / 2, z);
    try {
      const data = await archive.getTile(key);
      if (data && buildTileMeshes(data, key).mesh.triangleCount > 0)
        return true;
    } catch {
      // Not an MLT tile: keep looking, then report none.
    }
  }
  return false;
}
