import { readFileSync } from "node:fs";
import { decodeTileColumns } from "@maplibre/mlt-wasm";
import { describe, expect, it } from "vitest";
import { buildTileMeshes, fillGroundOffsets } from "./meshTile";

const FIXTURE = new URL(
  "../../../../test/fixtures/meshes/tiles/16/34588/21180.mlt",
  import.meta.url,
);
const V1_TILE = new URL(
  "../../../../test/synthetic/0x01/extent_131072.mlt",
  import.meta.url,
);
const KEY = { z: 16, x: 34588, y: 21180 };

function tileMetres(z: number, y: number): number {
  const n = Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z);
  const lat = Math.atan(Math.sinh(n));
  return (2 * Math.PI * 6378137 * Math.cos(lat)) / 2 ** z;
}

describe("buildTileMeshes", () => {
  const data = new Uint8Array(readFileSync(FIXTURE));
  const tile = buildTileMeshes(data, KEY);
  const { positions } = tile.mesh;

  it("builds every triangle of the fixture", () => {
    const [layer] = decodeTileColumns(data).layers;
    const triangles = (layer.geometry.indexBuffer?.length ?? 0) / 3;
    expect(triangles).toBeGreaterThan(0);
    expect(tile.mesh.triangleCount).toBe(triangles);
    expect(tile.mesh.indices.length).toBe(triangles * 3);
  });

  it("places vertices in metres east and north of the tile corner", () => {
    const size = tileMetres(KEY.z, KEY.y);
    for (let i = 0; i < positions.length; i += 3) {
      expect(positions[i]).toBeGreaterThanOrEqual(-1);
      expect(positions[i]).toBeLessThanOrEqual(size + 1);
      expect(positions[i + 1]).toBeLessThanOrEqual(1);
      expect(positions[i + 1]).toBeGreaterThanOrEqual(-(size + 1));
    }
  });

  it("keeps heights relative to the ground", () => {
    let top = Number.NEGATIVE_INFINITY;
    for (let i = 2; i < positions.length; i += 3) {
      top = Math.max(top, positions[i]);
    }
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(400);
  });

  it("gives every vertex a feature with a centre in the tile", () => {
    const { featureOfVertex } = tile.mesh;
    const features = tile.featureCenters.length / 2;
    expect(featureOfVertex.length).toBe(positions.length / 3);
    expect(Math.max(...featureOfVertex)).toBeLessThan(features);
    const west = (KEY.x / 2 ** KEY.z) * 360 - 180;
    const east = ((KEY.x + 1) / 2 ** KEY.z) * 360 - 180;
    for (let f = 0; f < features; f++) {
      expect(tile.featureCenters[2 * f]).toBeGreaterThan(west - 0.01);
      expect(tile.featureCenters[2 * f]).toBeLessThan(east + 0.01);
    }
  });

  it("returns no meshes for a tile without a Meshes layer", () => {
    const empty = buildTileMeshes(new Uint8Array(readFileSync(V1_TILE)), {
      z: 0,
      x: 0,
      y: 0,
    });
    expect(empty.mesh.triangleCount).toBe(0);
    expect(empty.mesh.positions.length).toBe(0);
  });
});

describe("fillGroundOffsets", () => {
  it("uses 0 until an elevation is known", () => {
    const out = new Float32Array(3);
    fillGroundOffsets(new Uint32Array([0, 0, 1]), [null, 12.5], out);
    expect([...out]).toEqual([0, 0, 12.5]);
  });
});
