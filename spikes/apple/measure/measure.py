#!/usr/bin/env python3
"""Plan 203 step 5: measures options A, B and C on one simulator.

  python3 spikes/apple/measure/measure.py <device-udid> <label> [A] [B] [C]

Needs the Release simulator builds (see spikes/apple/README.md). For A and B:
5 launches with `-autorun measure` (start-up to engine-ready, cold solve,
warm solve), then one `-autorun full` (identical Calls for both seeds, and the
rest), sampling from the host every ~0.25 s:
  - `footprint` of the app process and of every WebKit WebContent process
    under this simulator's launchd_sim (peak kept);
  - `lsof -i` on the app, WebContent and Networking processes (sockets counted).
For C: the XCTest solver probe with 5 runs per stage.
Raw output: spikes/apple/.build-out/results/measure-<label>.json
"""
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
APPLE = os.path.dirname(HERE)
OUT = os.path.join(APPLE, ".build-out", "results")
APPS = {
    "A": ("app.evenrota.spike.a", os.path.join(APPLE, ".build-out/dd-A-rel/Build/Products/Release-iphonesimulator/SpikeA.app")),
    "B": ("app.evenrota.spike.b", os.path.join(APPLE, ".build-out/dd-B-rel/Build/Products/Release-iphonesimulator/SpikeB.app")),
}
REFS = {"none": "reference-none.json", "1": "reference-1.json", "arabic-none": "reference-arabic-none.json"}


def sh(*args, check=True):
    return subprocess.run(args, capture_output=True, text=True, check=check).stdout


def launchd_sim_pid(udid):
    for line in sh("ps", "-axo", "pid=,args=").splitlines():
        if "launchd_sim" in line and udid in line:
            return int(line.split()[0])
    return None


def children(ppid, needle):
    pids = []
    for line in sh("ps", "-axo", "pid=,ppid=,args=").splitlines():
        parts = line.split(None, 2)
        if len(parts) == 3 and int(parts[1]) == ppid and needle in parts[2]:
            pids.append(int(parts[0]))
    return pids


def footprint(pid):
    out = sh("footprint", "-f", "bytes", "--noCategories", "-p", str(pid), check=False)
    m = re.search(r"Footprint: (\d+) B", out)
    return int(m.group(1)) if m else 0


def sockets(pid):
    out = sh("lsof", "-nP", "-i", "-a", "-p", str(pid), check=False)
    return max(0, len(out.strip().splitlines()) - 1) if out.strip() else 0


def run_app(udid, option, mode, label, timeout=240):
    bundle, _ = APPS[option]
    data = sh("xcrun", "simctl", "get_app_container", udid, bundle, "data").strip()
    docs = os.path.join(data, "Documents")
    phase = os.path.join(docs, f"phase-{label}.txt")
    if os.path.exists(phase):
        os.remove(phase)
    t0 = time.time()
    out = sh("xcrun", "simctl", "launch", udid, bundle, "-autorun", mode, "-runLabel", label)
    pid = int(out.strip().split(":")[-1])
    lsim = launchd_sim_pid(udid)
    peak = {"app": 0, "webContent": 0, "networking": 0}
    socks = {"app": 0, "webContent": 0, "networking": 0}
    samples = 0
    wc_seen = set()
    while time.time() - t0 < timeout:
        try:
            if open(phase).read().strip() == "done":
                break
        except OSError:
            pass
        wc = children(lsim, "com.apple.WebKit.WebContent") if lsim else []
        net = children(lsim, "com.apple.WebKit.Networking") if lsim else []
        wc_seen.update(wc)
        peak["app"] = max(peak["app"], footprint(pid))
        socks["app"] = max(socks["app"], sockets(pid))
        for p in wc:
            peak["webContent"] = max(peak["webContent"], footprint(p))
            socks["webContent"] = max(socks["webContent"], sockets(p))
        for p in net:
            peak["networking"] = max(peak["networking"], footprint(p))
            socks["networking"] = max(socks["networking"], sockets(p))
        samples += 1
        time.sleep(0.2)
    try:
        with open(os.path.join(docs, f"results-{label}.json")) as f:
            res = json.load(f)
    except OSError:
        shot = os.path.join(OUT, f"failed-{option}-{udid[:8]}-{label}.png")
        sh("xcrun", "simctl", "io", udid, "screenshot", shot, check=False)
        alive = str(pid) in sh("ps", "-axo", "pid=", check=False).split()
        sh("xcrun", "simctl", "terminate", udid, bundle, check=False)
        return {"failed": True, "appStillRunning": alive, "screenshot": shot, "wallSeconds": time.time() - t0}, docs
    res.pop("log", None) if mode == "measure" else None
    res["host"] = {"peakFootprintBytes": peak, "maxInternetSockets": socks, "samples": samples,
                   "webContentPids": sorted(wc_seen), "wallSeconds": time.time() - t0}
    return res, docs


def same(path, ref):
    try:
        return open(path, "rb").read() == open(os.path.join(APPLE, "shared", ref), "rb").read()
    except OSError:
        return False


def main():
    udid, label, options = sys.argv[1], sys.argv[2], sys.argv[3:] or ["A", "B", "C"]
    os.makedirs(OUT, exist_ok=True)
    for line in sh("xcrun", "simctl", "list", "devices", "booted").splitlines():
        m = re.search(r"\(([0-9A-F-]{36})\) \(Booted\)", line)
        if m and m.group(1) != udid:
            sh("xcrun", "simctl", "shutdown", m.group(1), check=False)  # one simulator at a time
    sh("xcrun", "simctl", "boot", udid, check=False)
    sh("xcrun", "simctl", "bootstatus", udid, "-b")
    report = {"device": label, "udid": udid, "options": {}}
    for option in [o for o in options if o in APPS]:
        bundle, app = APPS[option]
        sh("xcrun", "simctl", "uninstall", udid, bundle, check=False)
        sh("xcrun", "simctl", "install", udid, app)
        runs = []
        failures = []
        attempt = 0
        while len(runs) < 5 and attempt < 8:
            attempt += 1
            i = attempt
            res, docs = run_app(udid, option, "measure", str(i), timeout=90)
            if res.get("failed"):
                failures.append({"attempt": i, **res})
                print(option, label, "attempt", i, "FAILED", res, flush=True)
                continue
            canon = os.path.join(docs, "A-none.json" if option == "A" else f"B-none-{i}.json")
            res["identicalNone"] = same(canon, REFS["none"])
            runs.append(res)
            print(option, label, "run", i, json.dumps({k: res.get(k) for k in ("startupToReadyMs", "coldSolveMs", "cold", "warm", "identicalNone")}), res["host"]["peakFootprintBytes"], res["host"]["maxInternetSockets"], flush=True)
        for _ in range(2):
            full, docs = run_app(udid, option, "full", "full")
            if not full.get("failed"):
                break
            failures.append({"attempt": "full", **full})
        names = ["none", "1", "arabic-none"] if option == "A" else ["none", "1"]
        full["identical"] = {n: same(os.path.join(docs, f"{option}-{n}.json"), REFS[n]) for n in names}
        print(option, label, "full identical", full["identical"], "sockets", full["host"]["maxInternetSockets"], flush=True)
        entry = {"measure": runs, "full": full, "failedAttempts": failures, "attempts": attempt}
        if option == "B":
            rel, _ = run_app(udid, option, "relaunch", "relaunch")
            entry["relaunch"] = rel
            print(option, label, "relaunch idb", rel.get("idbAfterRelaunch"), "file", rel.get("fileInputInjected"), flush=True)
        report["options"][option] = entry
    if "C" in options:
        env = dict(os.environ, TEST_RUNNER_SPIKE_LABEL=f"measure-{label}", TEST_RUNNER_SPIKE_RUNS="5")
        r = subprocess.run(["xcodebuild", "-project", os.path.join(APPLE, "C-native/SpikeC.xcodeproj"), "-scheme", "SpikeCTests",
                            "-configuration", "Release", "-destination", f"id={udid}", "-derivedDataPath", os.path.join(APPLE, ".build-out/dd-C"),
                            "-collect-test-diagnostics", "never", "test-without-building"], capture_output=True, text=True, env=env)
        with open(os.path.join(OUT, "C", f"measure-{label}.json")) as f:
            report["options"]["C"] = json.load(f)
        report["options"]["C"]["xcodebuildExit"] = r.returncode
        print("C", label, "done, exit", r.returncode, flush=True)
    with open(os.path.join(OUT, f"measure-{label}.json"), "w") as f:
        json.dump(report, f, indent=1, ensure_ascii=False)
    sh("xcrun", "simctl", "shutdown", udid, check=False)


if __name__ == "__main__":
    main()
