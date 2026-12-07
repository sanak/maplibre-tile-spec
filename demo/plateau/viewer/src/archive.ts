import { FileSource, PMTiles } from "pmtiles";
import type { TileKey } from "./meshTile";

/** A tile archive the mesh layer reads from. */
export interface TileArchive {
  getTile(k: TileKey): Promise<Uint8Array | undefined>;
  /** west, south, east, north in degrees. */
  bounds: [number, number, number, number];
  minZoom: number;
  maxZoom: number;
}

/** Opens a PMTiles archive at a URL (read with Range Requests) or from a local file. */
export async function openArchive(source: string | File): Promise<TileArchive> {
  const pmtiles = new PMTiles(
    typeof source === "string" ? source : new FileSource(source),
  );
  const header = await pmtiles.getHeader();
  return {
    async getTile(k) {
      const tile = await pmtiles.getZxy(k.z, k.x, k.y);
      return tile ? new Uint8Array(tile.data) : undefined;
    },
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
  };
}
