import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  drawable,
  MAX_TILES,
  selectTiles,
  type ViewParams,
} from "./tileSelection";

const TOKYO_STATION: [number, number] = [139.7671, 35.6812];
// Chiyoda, Chuo and Minato, roughly.
const DATA_BOUNDS = lngLatBounds(139.7, 35.6, 139.8, 35.72);

function mercX(lng: number): number {
  return (lng + 180) / 360;
}
function mercY(lat: number): number {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}
function lngLatBounds(
  w: number,
  s: number,
  e: number,
  n: number,
): [number, number, number, number] {
  return [mercX(w), mercY(n), mercX(e), mercY(s)];
}

/** A MapLibre-like view: 1024x768 px, 36.87 degree vertical field of view, mercator units. */
function view(
  zoom: number,
  pitchDeg: number,
  dataBounds = DATA_BOUNDS,
): ViewParams {
  const worldSize = 512 * 2 ** zoom;
  const fov = 36.87;
  const d0 = 384 / Math.tan((fov / 2) * (Math.PI / 180)) / worldSize;
  const cx = mercX(TOKYO_STATION[0]);
  const cy = mercY(TOKYO_STATION[1]);
  const pitch = (pitchDeg * Math.PI) / 180;
  const camera = new PerspectiveCamera(fov, 1024 / 768, d0 / 100, d0 * 50);
  camera.up.set(0, 0, 1);
  camera.position.set(cx, cy + d0 * Math.sin(pitch), d0 * Math.cos(pitch));
  camera.lookAt(new Vector3(cx, cy, 0));
  camera.updateMatrixWorld();
  const matrix = camera.projectionMatrix
    .clone()
    .multiply(camera.matrixWorldInverse);
  return {
    zoom,
    camera: [camera.position.x, camera.position.y, camera.position.z],
    center: [cx, cy],
    frustum: matrix.toArray(),
    dataBounds,
    minZoom: 11,
    maxZoom: 16,
  };
}

const key = (z: number, x: number, y: number) => ({ z, x, y });

describe("selectTiles", () => {
  it("selects zoom-15 tiles under a top-down view", () => {
    const tiles = selectTiles(view(15, 0));
    expect(tiles.length).toBeGreaterThan(0);
    expect(new Set(tiles.map((t) => t.z))).toEqual(new Set([15]));
    expect(tiles).toContainEqual(key(15, 29106, 12903));
  });

  it("uses lower zooms far away when tilted", () => {
    const tiles = selectTiles(view(15, 80));
    const zooms = tiles.map((t) => t.z);
    expect(Math.min(...zooms)).toBeLessThan(Math.max(...zooms));
    expect(tiles.length).toBeLessThanOrEqual(MAX_TILES);
  });

  it("selects nothing outside the data", () => {
    expect(selectTiles(view(15, 0, lngLatBounds(0, 0, 1, 1)))).toEqual([]);
  });
});

describe("drawable", () => {
  it("falls back to a loaded parent", () => {
    const has = (k: { z: number; x: number; y: number }) =>
      k.z === 15 && k.x === 29106 && k.y === 12903;
    expect(drawable([key(16, 58212, 25806)], has)).toEqual([
      key(15, 29106, 12903),
    ]);
  });

  it("falls back to loaded children when no parent is loaded", () => {
    const has = (k: { z: number; x: number; y: number }) =>
      k.z === 16 && k.x === 58213 && k.y === 25807;
    expect(drawable([key(15, 29106, 12903)], has)).toEqual([
      key(16, 58213, 25807),
    ]);
  });

  it("draws a parent once for several wanted children", () => {
    const has = (k: { z: number; x: number; y: number }) => k.z === 15;
    expect(
      drawable([key(16, 58212, 25806), key(16, 58213, 25806)], has),
    ).toEqual([key(15, 29106, 12903)]);
  });
});
