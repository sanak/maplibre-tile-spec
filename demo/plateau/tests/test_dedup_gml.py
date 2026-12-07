"""Tests for tools/dedup_gml.py. Run: python3 -I -m unittest discover -s demo/plateau/tests"""

import importlib.util
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "dedup_gml.py"


def load_tool():
    spec = importlib.util.spec_from_file_location("dedup_gml", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


HEADER = (
    "﻿<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    '<core:CityModel xmlns:core="http://www.opengis.net/citygml/2.0" '
    'xmlns:bldg="http://www.opengis.net/citygml/building/2.0" '
    'xmlns:gml="http://www.opengis.net/gml">\n'
    "\t<gml:boundedBy/>\n"
)
FOOTER = "</core:CityModel>\n"


def member(gml_id: str) -> str:
    return (
        "\t<core:cityObjectMember>\n"
        f'\t\t<bldg:Building gml:id="{gml_id}">\n'
        f'\t\t\t<bldg:lod1Solid><gml:Solid gml:id="solid_{gml_id}"/></bldg:lod1Solid>\n'
        "\t\t</bldg:Building>\n"
        "\t</core:cityObjectMember>\n"
    )


def gml(*ids: str) -> str:
    return HEADER + "".join(member(i) for i in ids) + FOOTER


class DedupTest(unittest.TestCase):
    def setUp(self):
        self.tool = load_tool()
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.src = root / "in"
        self.out = root / "out"
        self.src.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def test_duplicate_kept_once_in_ward_order(self):
        (self.src / "13102_a.gml").write_text(gml("bldg_dup", "bldg_only"), encoding="utf-8")
        (self.src / "13101_a.gml").write_text(gml("bldg_dup"), encoding="utf-8")

        stats = self.tool.dedup(self.src, self.out)

        first = (self.out / "13101_a.gml").read_text(encoding="utf-8")
        second = (self.out / "13102_a.gml").read_text(encoding="utf-8")
        self.assertEqual(first.count('gml:id="bldg_dup"'), 1)
        self.assertNotIn('gml:id="bldg_dup"', second)
        self.assertIn('gml:id="bldg_only"', second)
        self.assertEqual(stats, {"objects": 2, "duplicates": 1, "buildings": 2})

    def test_preserves_header_and_footer(self):
        text = gml("bldg_a")
        (self.src / "13101_a.gml").write_text(text, encoding="utf-8")

        self.tool.dedup(self.src, self.out)

        self.assertEqual((self.out / "13101_a.gml").read_bytes(), text.encode("utf-8"))


if __name__ == "__main__":
    unittest.main()
