"""Drop CityGML city objects whose gml:id an earlier file already holds.

Usage: python3 -I dedup_gml.py <in_dir> <out_dir>

Reads <in_dir>/*.gml in file-name order (the ward code prefix makes that ward order),
keeps the first core:cityObjectMember of each gml:id and writes every file to <out_dir>
under the same name. Every other byte of a file is copied as it is. The last line
printed is a JSON object of counts.
"""

import json
import re
import sys
from pathlib import Path

OPEN = b"<core:cityObjectMember>"
CLOSE = b"</core:cityObjectMember>"
GML_ID = re.compile(rb'gml:id="([^"]*)"')
BUILDING = re.compile(rb"<bldg:Building[\s>]")


def _members(data: bytes):
    """Yields (start, end, gml_id) of each member, `end` past its closing tag and line break."""
    at = 0
    while (start := data.find(OPEN, at)) != -1:
        close = data.find(CLOSE, start)
        if close == -1:
            raise ValueError("unclosed core:cityObjectMember")
        end = close + len(CLOSE)
        if data[end : end + 2] == b"\r\n":
            end += 2
        elif data[end : end + 1] == b"\n":
            end += 1
        # Take the indentation before the member with it.
        line = data.rfind(b"\n", 0, start) + 1
        if data[line:start].strip() == b"":
            start = line
        found = GML_ID.search(data, start, end)
        yield start, end, found.group(1) if found else None
        at = end


def dedup(in_dir: Path, out_dir: Path) -> dict[str, int]:
    out_dir.mkdir(parents=True, exist_ok=True)
    seen: set[bytes] = set()
    stats = {"objects": 0, "duplicates": 0, "buildings": 0}
    for path in sorted(in_dir.glob("*.gml")):
        data = path.read_bytes()
        kept = []
        at = 0
        for start, end, gml_id in _members(data):
            if gml_id is not None and gml_id in seen:
                stats["duplicates"] += 1
                kept.append(data[at:start])
                at = end
                continue
            if gml_id is not None:
                seen.add(gml_id)
            stats["objects"] += 1
            if BUILDING.search(data, start, end):
                stats["buildings"] += 1
        kept.append(data[at:])
        (out_dir / path.name).write_bytes(b"".join(kept))
    return stats


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    stats = dedup(Path(argv[1]), Path(argv[2]))
    print(json.dumps(stats))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
