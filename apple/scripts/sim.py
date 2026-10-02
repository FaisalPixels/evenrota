#!/usr/bin/env python3
"""Simulator helpers for the Apple scripts (plan 204). Standard library only.

  sim.py udid "<device type name>" <os>   prints the UDID, creating the simulator if missing
  sim.py boot <udid>                      shuts every other simulator down, then boots this one
  sim.py children <udid> <needle>         PIDs of this simulator's processes whose command contains needle
  sim.py summary <xcresult>               prints passed/failed/skipped counts from a test result bundle
  sim.py warnings <xcresult>              prints the build warning count, then each warning
  sim.py screenshots <xcresult> <dir>     exports the screenshots attached to the tests, by name
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile


def sh(*args, check=True):
    return subprocess.run(args, capture_output=True, text=True, check=check).stdout


def simctl_json(*what):
    return json.loads(sh("xcrun", "simctl", "list", *what, "-j"))


def udid(name, version):
    runtimes = [r for r in simctl_json("runtimes")["runtimes"] if r.get("platform") == "iOS" and r["version"].startswith(version) and r.get("isAvailable")]
    if not runtimes:
        sys.exit(f"error: no iOS {version} simulator runtime is installed")
    runtime = runtimes[0]
    devices = simctl_json("devices")["devices"].get(runtime["identifier"], [])
    for d in devices:
        if d["name"] == name and d.get("isAvailable", True):
            return d["udid"]
    types = [t for t in simctl_json("devicetypes")["devicetypes"] if t["name"] == name]
    if not types:
        sys.exit(f"error: Xcode has no device type named {name!r}")
    created = subprocess.run(["xcrun", "simctl", "create", name, types[0]["identifier"], runtime["identifier"]], capture_output=True, text=True)
    if created.returncode != 0:
        sys.exit(f"error: cannot create {name} on iOS {version}: {created.stderr.strip()}")
    return created.stdout.strip()


def boot(target):
    for runtime, devices in simctl_json("devices")["devices"].items():
        for d in devices:
            if d["state"] == "Booted" and d["udid"] != target:
                sh("xcrun", "simctl", "shutdown", d["udid"], check=False)
    sh("xcrun", "simctl", "boot", target, check=False)
    sh("xcrun", "simctl", "bootstatus", target, "-b")


def children(target, needle):
    rows = [line.split(None, 2) for line in sh("ps", "-axo", "pid=,ppid=,args=").splitlines()]
    launchd = [int(r[0]) for r in rows if len(r) == 3 and "launchd_sim" in r[2] and target in r[2]]
    if not launchd:
        return []
    return [int(r[0]) for r in rows if len(r) == 3 and int(r[1]) == launchd[0] and needle in r[2]]


def summary(path):
    s = json.loads(sh("xcrun", "xcresulttool", "get", "test-results", "summary", "--path", path))
    return s


def warnings(path):
    b = json.loads(sh("xcrun", "xcresulttool", "get", "build-results", "--path", path))
    return b.get("warningCount", 0), [w.get("message", "") for w in b.get("warnings", [])]


def screenshots(path, dest):
    os.makedirs(dest, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        sh("xcrun", "xcresulttool", "export", "attachments", "--path", path, "--output-path", tmp)
        with open(os.path.join(tmp, "manifest.json")) as f:
            manifest = json.load(f)
        count = 0
        for test in manifest:
            for a in test.get("attachments", []):
                src = os.path.join(tmp, a["exportedFileName"])
                if not src.endswith(".png"):
                    continue
                name = re.sub(r"_\d+_[0-9A-F-]{36}\.png$", ".png", a["suggestedHumanReadableName"])
                shutil.copyfile(src, os.path.join(dest, name))
                count += 1
    return count


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "udid":
        print(udid(sys.argv[2], sys.argv[3]))
    elif cmd == "boot":
        boot(sys.argv[2])
    elif cmd == "children":
        print(" ".join(str(p) for p in children(sys.argv[2], sys.argv[3])))
    elif cmd == "summary":
        s = summary(sys.argv[2])
        dev = (s.get("devicesAndConfigurations") or [{}])[0].get("device", {})
        print(f"{dev.get('deviceName', '?')} iOS {dev.get('osVersion', '?')}: {s.get('result')}: "
              f"{s.get('passedTests', 0)} passed, {s.get('failedTests', 0)} failed, {s.get('skippedTests', 0)} skipped "
              f"(of {s.get('totalTestCount', 0)})")
        for f in s.get("testFailures", []):
            print(f"  FAILED {f.get('testIdentifierString', '?')}: {f.get('failureText', '')}")
        sys.exit(0 if s.get("failedTests", 0) == 0 and s.get("result") == "Passed" else 1)
    elif cmd == "warnings":
        n, messages = warnings(sys.argv[2])
        print(n)
        for m in messages:
            print(f"  warning: {m}")
    elif cmd == "screenshots":
        print(screenshots(sys.argv[2], sys.argv[3]))
    else:
        sys.exit(f"unknown command {cmd}")
