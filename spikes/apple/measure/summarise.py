#!/usr/bin/env python3
"""Summarises spikes/apple/.build-out/results/measure-<device>.json into the
numbers the ADR's evidence table quotes (median and range of 5)."""
import glob
import json
import os
import statistics

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".build-out", "results")


def mr(xs, unit="", scale=1.0, fmt="{:.0f}"):
    xs = [x * scale for x in xs if x is not None]
    if not xs:
        return "n/a"
    return f"{fmt.format(statistics.median(xs))}{unit} ({fmt.format(min(xs))}–{fmt.format(max(xs))})"


for path in sorted(glob.glob(os.path.join(OUT, "measure-*.json"))):
    d = json.load(open(path))
    print(f"\n## {d['device']}")
    for opt in ("A", "B"):
        e = d["options"].get(opt)
        if not e:
            continue
        runs = e["measure"]
        cold = [r.get("coldSolveMs") if opt == "A" else r.get("cold") for r in runs]
        coldwall = [r.get("coldWallMs") for r in runs] if opt == "A" else None
        warm = [(r["warm"][0]["solveMs"] if opt == "A" else r["warm"]["ms"]) for r in runs]
        start = [r["startupToReadyMs"] for r in runs]
        app = [r["host"]["peakFootprintBytes"]["app"] for r in runs] + [e["full"]["host"]["peakFootprintBytes"]["app"]]
        wc = [r["host"]["peakFootprintBytes"]["webContent"] for r in runs] + [e["full"]["host"]["peakFootprintBytes"]["webContent"]]
        socks = max(max(r["host"]["maxInternetSockets"].values()) for r in runs + [e["full"]] + ([e["relaunch"]] if "relaunch" in e else []))
        ident = all(r["identicalNone"] for r in runs) and all(e["full"]["identical"].values())
        print(f"{opt}: cold solve {mr(cold, ' ms')}" + (f" [wall incl. bridge {mr(coldwall, ' ms')}]" if coldwall else ""))
        print(f"{opt}: warm solve {mr(warm, ' ms')}")
        print(f"{opt}: start-up to engine-ready {mr(start, ' ms')}  (run 1 is the first launch after install)")
        print(f"{opt}: peak app footprint {mr(app, ' MB', 1e-6)}; peak WebContent {mr(wc, ' MB', 1e-6)}")
        print(f"{opt}: identical Calls (5 measure runs + full: {list(e['full']['identical'])}): {ident}; max Internet sockets on app/WebContent/Networking: {socks}")
        if opt == "A":
            f = e["full"]
            print(f"A: backup {f.get('backup', {}).get('outBytes')} bytes; arabic echo byte-equal {f.get('arabicEchoByteEqual')}; cancel→reject {f.get('cancelToRejectMs', 0):.0f} ms; after cancel same Calls {f.get('afterCancelSameCalls')}; probe {f.get('probeBlocked')}")
        else:
            f = e["full"]
            print(f"B: env {f.get('env')}; downloads {[x['name'].rsplit('.',1)[-1] + ':' + str(x['bytes']) for x in f.get('downloads', [])]}; share presented {f.get('sharePresented')}; scan {f.get('scanBridge')}; UI generate {f.get('uiJourney', {}).get('generateMs')} ms")
            r = e["relaunch"]
            print(f"B: relaunch IDB {r.get('idbAfterRelaunch')}; file input {r.get('fileInputInjected')!r}")
    c = d["options"].get("C")
    if c:
        stages = {s["stage"]: s for s in c["stages"]}
        n = len(stages["none-cover"]["secondsRuns"])
        total = [sum(stages[f"none-{st}"]["secondsRuns"][i] for st in ("cover", "strict", "soft")) * 1000 for i in range(n)]
        total1 = [sum(stages[f"1-{st}"]["secondsRuns"][i] for st in ("cover", "strict", "soft")) * 1000 for i in range(n)]
        print(f"C: native solve, no seed, 3 stages: run 1 {total[0]:.0f} ms; runs 2–{n} {mr(total[1:], ' ms')}; seed 1 {mr(total1, ' ms')}")
        print(f"C: peak footprint {c['peakFootprintBytes']/1e6:.0f} MB (baseline {c['baselineFootprintBytes']/1e6:.0f} MB)")
        for s in c["stages"]:
            print(f"C:   {s['stage']}: {s['nativeStatus']} obj {s['nativeObjective']} vs wasm {s['wasmObjective']} exact={s['objectiveExact']} primal equal={s['primalExactlyEqual']} ({s['primalDiffering']} of {s['primalColumns']} columns differ)")
