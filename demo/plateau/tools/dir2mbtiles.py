"""Pack a z/x/y.mlt tile tree into an MBTiles file, tile bytes unchanged.

Usage: python3 -I dir2mbtiles.py <tiles_dir> <out.mbtiles> --name N --attribution A --description D

Rows are stored TMS-style (tile_row = 2**z - 1 - y), as MBTiles requires. bounds come
from the tiles of the highest zoom, and center is their middle at zoom 15.
"""

import argparse
import math
import sqlite3
import sys
from pathlib import Path


def _lon(x: float, z: int) -> float:
    return x / 2**z * 360.0 - 180.0


def _lat(y: float, z: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2**z))))


def _tiles(root: Path):
    for path in root.glob("*/*/*.mlt"):
        yield int(path.parent.parent.name), int(path.parent.name), int(path.stem), path


def convert(tiles_dir: Path, out: Path, *, name: str, attribution: str, description: str) -> int:
    tiles = sorted(_tiles(tiles_dir))
    if not tiles:
        raise ValueError(f"no z/x/y.mlt tiles under {tiles_dir}")
    if out.exists():
        out.unlink()
    db = sqlite3.connect(out)
    db.executescript(
        "CREATE TABLE metadata (name TEXT, value TEXT);"
        "CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);"
        "CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);"
    )
    db.executemany(
        "INSERT INTO tiles VALUES (?, ?, ?, ?)",
        ((z, x, 2**z - 1 - y, path.read_bytes()) for z, x, y, path in tiles),
    )
    min_zoom = min(t[0] for t in tiles)
    max_zoom = max(t[0] for t in tiles)
    top = [t for t in tiles if t[0] == max_zoom]
    w = _lon(min(x for _, x, _, _ in top), max_zoom)
    e = _lon(max(x for _, x, _, _ in top) + 1, max_zoom)
    n = _lat(min(y for _, _, y, _ in top), max_zoom)
    s = _lat(max(y for _, _, y, _ in top) + 1, max_zoom)
    metadata = {
        "name": name,
        "format": "mlt",
        "minzoom": str(min_zoom),
        "maxzoom": str(max_zoom),
        "bounds": f"{w:.6f},{s:.6f},{e:.6f},{n:.6f}",
        "center": f"{(w + e) / 2:.6f},{(s + n) / 2:.6f},15",
        "attribution": attribution,
        "description": description,
    }
    db.executemany("INSERT INTO metadata VALUES (?, ?)", metadata.items())
    db.commit()
    db.close()
    return len(tiles)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tiles_dir", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--name", required=True)
    parser.add_argument("--attribution", required=True)
    parser.add_argument("--description", required=True)
    args = parser.parse_args(argv[1:])
    count = convert(
        args.tiles_dir, args.out, name=args.name, attribution=args.attribution, description=args.description
    )
    print(f"dir2mbtiles: {count} tile(s) -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
