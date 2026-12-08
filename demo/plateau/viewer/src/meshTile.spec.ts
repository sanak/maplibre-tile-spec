import { readFileSync } from "node:fs";
import { decodeTileColumns } from "@maplibre/mlt-wasm";
import { describe, expect, it } from "vitest";
import { archiveHasMeshes, buildTileMeshes } from "./meshTile";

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

describe("archiveHasMeshes", () => {
  const fixture = new Uint8Array(readFileSync(FIXTURE));
  const lng = (x: number) => (x / 2 ** KEY.z) * 360 - 180;
  const lat = (y: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** KEY.z))) * 180) /
    Math.PI;
  // An archive covering exactly the fixture tile, serving `bytes` for every tile.
  const archive = (bytes: Uint8Array | undefined) => ({
    getTile: async () => bytes,
    bounds: [lng(KEY.x), lat(KEY.y + 1), lng(KEY.x + 1), lat(KEY.y)] as [
      number,
      number,
      number,
      number,
    ],
    minZoom: KEY.z,
    maxZoom: KEY.z,
  });

  it("finds the meshes of a Meshes tile", async () => {
    expect(await archiveHasMeshes(archive(fixture))).toBe(true);
  });

  it("finds none in an MLT tile without a Meshes layer", async () => {
    const v1 = new Uint8Array(readFileSync(V1_TILE));
    expect(await archiveHasMeshes(archive(v1))).toBe(false);
  });

  it("finds none when the tiles are missing or not MLT", async () => {
    expect(await archiveHasMeshes(archive(undefined))).toBe(false);
    expect(
      await archiveHasMeshes(archive(new Uint8Array([0x1f, 0x8b, 1, 2, 3]))),
    ).toBe(false);
  });
});
