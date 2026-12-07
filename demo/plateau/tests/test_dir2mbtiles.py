"""Tests for tools/dir2mbtiles.py. Run: python3 -I -m unittest discover -s demo/plateau/tests"""

import importlib.util
import sqlite3
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "dir2mbtiles.py"


def load_tool():
    spec = importlib.util.spec_from_file_location("dir2mbtiles", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Dir2MbtilesTest(unittest.TestCase):
    def setUp(self):
        self.tool = load_tool()
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.tiles = root / "tiles"
        self.out = root / "out.mbtiles"
        for (z, x, y), data in {(11, 1818, 806): b"low", (16, 58210, 25806): b"high"}.items():
            path = self.tiles / str(z) / str(x) / f"{y}.mlt"
            path.parent.mkdir(parents=True)
            path.write_bytes(data)
        self.tool.convert(self.tiles, self.out, name="n", attribution="a", description="d")
        self.db = sqlite3.connect(self.out)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_stores_tiles_with_tms_rows(self):
        row = self.db.execute(
            "SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?",
            (11, 1818, 2**11 - 1 - 806),
        ).fetchone()
        self.assertEqual(row, (b"low",))

    def test_writes_metadata(self):
        meta = dict(self.db.execute("SELECT name, value FROM metadata"))
        self.assertEqual(meta["format"], "mlt")
        self.assertEqual((meta["minzoom"], meta["maxzoom"]), ("11", "16"))
        self.assertEqual((meta["name"], meta["attribution"], meta["description"]), ("n", "a", "d"))
        w, s, e, n = map(float, meta["bounds"].split(","))
        # Tile 16/58210/25806 spans 139.75708..139.76257 E, 35.67961..35.68407 N.
        self.assertAlmostEqual(w, 139.75708, places=5)
        self.assertAlmostEqual(e, 139.76257, places=5)
        self.assertAlmostEqual(s, 35.67961, places=5)
        self.assertAlmostEqual(n, 35.68407, places=5)
        lon, lat, zoom = meta["center"].split(",")
        self.assertEqual(zoom, "15")
        self.assertTrue(w <= float(lon) <= e and s <= float(lat) <= n)


if __name__ == "__main__":
    unittest.main()
