#!/usr/bin/env python3
"""Check host Vision observations, ignoring transient data unused by textItems.

All text, regions, candidates, table/list structure, confidence and dimensions
remain compared. Only UUIDs and the root document's opaque segmentation archive
are excluded: that archive changes between identical host requests and is never
read by textItems. The Swift host harness also compares the committed fixture's
exact converted items and counts against live output. Recorded data is retained
verbatim, including UUIDs and the segmentation archive.
"""
import json
from pathlib import Path
import sys


def comparable(value, path=()):
    if isinstance(value, dict):
        return {key: comparable(item, (*path, key)) for key, item in value.items()
                if key != "uuid" and not (path == ("observations", "document") and key == "region")}
    if isinstance(value, list):
        return [comparable(item, path) for item in value]
    return value


mode, actual_path, fixture_path = sys.argv[1:]
actual = Path(actual_path)
fixture = Path(fixture_path)
if mode == "--record":
    fixture.parent.mkdir(parents=True, exist_ok=True)
    fixture.write_bytes(actual.read_bytes())
    print(f"recorded host Vision fixture: {fixture}")
elif mode == "--check":
    if not fixture.is_file():
        sys.exit(f"FAIL: recorded Vision fixture missing: {fixture}")
    if comparable(json.loads(actual.read_bytes())) != comparable(json.loads(fixture.read_bytes())):
        sys.exit(f"FAIL: recorded Vision fixture is stale: {fixture}; inspect host observations before --record")
    print(f"recorded host Vision fixture current: {fixture} (UUIDs and unused root segmentation archive excluded)")
else:
    sys.exit(f"unknown mode: {mode}")
