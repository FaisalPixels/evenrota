#!/usr/bin/env python3
"""Physical-device selection and xcresult attachment export. No simctl calls."""
import argparse
import json
import math
import plistlib
from pathlib import Path
import shutil
import subprocess
import sys

SEEDS = list(range(1, 11))
STAGES = ["cover", "strict", "soft"]


def select_device(document, requested=None):
    candidates = []
    for device in document.get("result", {}).get("devices", []):
        props = device.get("properties", {})
        hardware = props.get("hardware", device.get("hardwareProperties", {}))
        connection = props.get("connection", device.get("connectionProperties", {}))
        state = props.get("state", device.get("deviceProperties", {}))
        # Fail closed: devicectl on Xcode 27 also lists simulators as connected.
        if hardware.get("reality") != "physical" or hardware.get("deviceType") != "iPhone":
            continue
        udid = hardware.get("udid")
        if not udid:
            continue
        if requested:
            if requested not in (udid, device.get("identifier")):
                continue
        elif (connection.get("state") != "connected" and connection.get("tunnelState") != "connected"):
            continue
        candidates.append((udid, state.get("name", "iPhone")))
    if len(candidates) != 1:
        raise ValueError("Expected exactly one physical iPhone. Connect, unlock and trust it; "
                         "use --device-id <UDID> if more than one is available. "
                         f"Matched {len(candidates)}; simulators never qualify.")
    return candidates[0][0]


def validate_measurement(result):
    errors = []
    if result.get("destination") != "physical-device":
        errors.append("result is not from a physical device")
    rows = result.get("rows", [])
    if [r.get("seed") for r in rows] != SEEDS:
        errors.append("measurement did not complete seeds 1–10")
    for row in rows:
        seed = row.get("seed")
        stages = row.get("stages", [])
        if [s.get("stage") for s in stages] != STAGES:
            errors.append(f"seed {seed}: expected cover/strict/soft")
        for stage in stages:
            if stage.get("status") != "optimal":
                errors.append(f"seed {seed}, stage {stage.get('stage')}: {stage.get('status')}")
            wall = stage.get("wallMs")
            if not isinstance(wall, (int, float)) or not math.isfinite(wall) or wall < 0:
                errors.append(f"seed {seed}, stage {stage.get('stage')}: wall time missing/invalid")
        if row.get("status") != "optimal":
            errors.append(f"seed {seed}: generate is {row.get('status')}")
        if not isinstance(row.get("hostAppFootprint", {}).get("peakBytes"), (float, int)) or row["hostAppFootprint"]["peakBytes"] <= 0:
            errors.append(f"seed {seed}: peak memory missing")
        solver = row.get("solverMemory", {})
        samples = solver.get("stages", [])
        if [s.get("stage") for s in samples] != STAGES:
            errors.append(f"seed {seed}: wasm linear memory stage samples missing")
        peaks = []
        for sample in samples:
            before, after, peak = (sample.get(k) for k in ("beforeBytes", "afterBytes", "peakBytes"))
            valid = all(isinstance(n, (int, float)) and math.isfinite(n) and n > 0 for n in (before, after, peak))
            if not valid or after < before or peak != max(before, after):
                errors.append(f"seed {seed}, stage {sample.get('stage')}: wasm linear memory invalid")
            else:
                peaks.append(peak)
        if not peaks or solver.get("maxSeenBytes") != max(peaks):
            errors.append(f"seed {seed}: wasm linear memory maximum missing/invalid")
    if result.get("passed") is not True or result.get("failures"):
        errors.append("measurement test reported failure")
    return errors



def configure_xctestrun(products, revision):
    files = list(Path(products).glob("*.xctestrun"))
    if len(files) != 1:
        raise ValueError(f"Expected one xctestrun, found {len(files)}")
    path = files[0]
    doc = plistlib.loads(path.read_bytes())
    if "TestConfigurations" in doc:
        targets = [t for c in doc["TestConfigurations"] for t in c.get("TestTargets", [])]
    else:
        targets = [v for v in doc.values() if isinstance(v, dict) and "TestBundlePath" in v]
    matched = [t for t in targets if t.get("BlueprintName") == "EvenrotaTests"]
    if len(matched) != 1:
        raise ValueError("Expected exactly one hosted EvenrotaTests target in xctestrun")
    target = matched[0]
    target.setdefault("EnvironmentVariables", {}).update(
        EVENROTA_IPHONE_MEASURE="1", EVENROTA_MEASURE_REVISION=revision)
    target["OnlyTestIdentifiers"] = ["WorstSeedTests/testRealIphoneMeasurement"]
    target["ParallelizationEnabled"] = False
    # Do not install a UI test runner or consume another free-provisioning app
    # slot. Retain the build's __TESTROOT__/__TESTHOST__ substitutions.
    if "TestConfigurations" in doc:
        for config in doc["TestConfigurations"]:
            config["TestTargets"] = [t for t in config.get("TestTargets", []) if t is target]
    else:
        doc = {k: v for k, v in doc.items() if k.startswith("__") or v is target}
    path.write_bytes(plistlib.dumps(doc))
    return path


def export_attachments(bundle, output):
    output = Path(output)
    attachments = output / "attachments"
    subprocess.run(["xcrun", "xcresulttool", "export", "attachments", "--path", bundle,
                    "--output-path", str(attachments)], check=True)
    manifest = json.loads((attachments / "manifest.json").read_text())
    found = {}
    for test in manifest:
        if "testRealIphoneMeasurement" not in test.get("testIdentifier", ""):
            continue
        for item in test.get("attachments", []):
            name = item["suggestedHumanReadableName"]
            for wanted in ("real-iphone.json", "real-iphone-summary.txt"):
                # xcresulttool can append a UUID/counter to the human name.
                if name == wanted or name.startswith(wanted + "_") or name.startswith(wanted.removesuffix(Path(wanted).suffix) + "_"):
                    found.setdefault(wanted, []).append(attachments / item["exportedFileName"])
    for wanted in ("real-iphone.json", "real-iphone-summary.txt"):
        matches = found.get(wanted, [])
        if len(matches) != 1:
            raise ValueError(f"Expected one {wanted} attachment, found {len(matches)}. See {attachments}/manifest.json")
        shutil.copyfile(matches[0], output / wanted)
    result = json.loads((output / "real-iphone.json").read_text())
    print((output / "real-iphone-summary.txt").read_text())
    errors = validate_measurement(result)
    if errors:
        raise ValueError("Measurement gate FAILED: " + "; ".join(errors))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    select = sub.add_parser("select")
    select.add_argument("devices_json")
    select.add_argument("--device-id")
    configure = sub.add_parser("configure-xctestrun")
    configure.add_argument("products")
    configure.add_argument("revision")
    export = sub.add_parser("export")
    export.add_argument("bundle")
    export.add_argument("output")
    args = parser.parse_args()
    if args.command == "select":
        print(select_device(json.loads(Path(args.devices_json).read_text()), args.device_id))
    elif args.command == "configure-xctestrun":
        print(configure_xctestrun(args.products, args.revision))
    else:
        export_attachments(args.bundle, args.output)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
