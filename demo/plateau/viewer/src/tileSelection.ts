import { Box3, Frustum, Matrix4 } from "three";
import type { TileKey } from "./meshTile";

/** The camera and data a tile choice depends on, in mercator units (0..1 across the world). */
export interface ViewParams {
  /** `map.getZoom()`. */
  zoom: number;
  /** The camera position, `map.getFreeCameraOptions().position`. */
  camera: [number, number, number];
  /** The map centre on the ground. */
  center: [number, number];
  /** `args.defaultProjectionData.mainMatrix`: mercator to clip space. */
  frustum: ArrayLike<number>;
  /** minX, minY, maxX, maxY of the tiled data. */
  dataBounds: [number, number, number, number];
  minZoom: number;
  maxZoom: number;
}

/** The most tiles one view draws. */
export const MAX_TILES = 300;
/** How tall a tile's box is assumed to be when testing it against the frustum, in metres. */
const TALLEST_METRES = 400;
const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137;

export function tileKeyString(k: TileKey): string {
  return `${k.z}/${k.x}/${k.y}`;
}

function latOfMercY(y: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * y)));
}

/**
 * The tiles a view wants: near tiles at high zoom, far ones at low zoom, as the fork's
 * meshes.html chooses them. Each tile asks for one zoom level fewer per doubling of its
 * distance from the camera, against the distance of the map centre.
 */
export function selectTiles(view: ViewParams): TileKey[] {
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().fromArray(Array.from(view.frustum)),
  );
  const [minX, minY, maxX, maxY] = view.dataBounds;
  const [camX, camY, camZ] = view.camera;
  const d0 = Math.hypot(camX - view.center[0], camY - view.center[1], camZ);
  const n = 2 ** view.minZoom;
  const queue: TileKey[] = [];
  for (let x = Math.floor(minX * n); x <= Math.floor(maxX * n); x++) {
    for (let y = Math.floor(minY * n); y <= Math.floor(maxY * n); y++) {
      queue.push({ z: view.minZoom, x, y });
    }
  }

  const box = new Box3();
  const result: TileKey[] = [];
  while (queue.length > 0) {
    const t = queue.shift() as TileKey;
    const size = 1 / 2 ** t.z;
    const x0 = t.x * size;
    const y0 = t.y * size;
    if (x0 > maxX || x0 + size < minX || y0 > maxY || y0 + size < minY) {
      continue;
    }
    const lat = latOfMercY(y0 + size / 2);
    const top = TALLEST_METRES / (EARTH_CIRCUMFERENCE * Math.cos(lat));
    box.min.set(x0, y0, 0);
    box.max.set(x0 + size, y0 + size, top);
    if (!frustum.intersectsBox(box)) continue;

    const d = Math.hypot(camX - (x0 + size / 2), camY - (y0 + size / 2), camZ);
    const want = Math.min(
      view.maxZoom,
      Math.max(
        view.minZoom,
        Math.floor(view.zoom + 0.5 - Math.log2(Math.max(1, d / d0))),
      ),
    );
    if (t.z < want && result.length + queue.length + 4 <= MAX_TILES) {
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        queue.push({ z: t.z + 1, x: t.x * 2 + dx, y: t.y * 2 + dy });
      }
    } else {
      result.push(t);
    }
  }
  return result;
}

/**
 * What to draw for `wanted` while tiles load: each tile when loaded, else its nearest
 * loaded ancestor, else its loaded descendants down to two levels, without repeats.
 */
export function drawable(
  wanted: TileKey[],
  has: (k: TileKey) => boolean,
): TileKey[] {
  const out = new Map<string, TileKey>();
  const add = (k: TileKey) => out.set(tileKeyString(k), k);
  for (const t of wanted) {
    if (has(t)) {
      add(t);
      continue;
    }
    let parent: TileKey | undefined;
    for (let z = t.z - 1; z >= 0 && !parent; z--) {
      const s = t.z - z;
      const p = { z, x: t.x >> s, y: t.y >> s };
      if (has(p)) parent = p;
    }
    if (parent) {
      add(parent);
      continue;
    }
    for (let depth = 1; depth <= 2; depth++) {
      const n = 2 ** depth;
      for (let dx = 0; dx < n; dx++) {
        for (let dy = 0; dy < n; dy++) {
          const c = { z: t.z + depth, x: t.x * n + dx, y: t.y * n + dy };
          if (has(c)) add(c);
        }
      }
    }
  }
  return [...out.values()];
}
