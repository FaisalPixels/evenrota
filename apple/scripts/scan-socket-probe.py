#!/usr/bin/env python3
# Gate l: sample only the selected simulator's app/test host and WebKit
# processes. No process is signalled. A sentinel ends this queue's probe.
import json, pathlib, subprocess, sys, time
from sim import children
udid, output = sys.argv[1:3]
output = pathlib.Path(output)
stop = output.with_suffix('.stop')
groups = {'app': 'Evenrota', 'WebContent': 'com.apple.WebKit.WebContent', 'Networking': 'com.apple.WebKit.Networking'}
counts = {key: 0 for key in groups}
readable = {key: 0 for key in groups}
seen = {key: set() for key in groups}
samples = 0
started = time.monotonic()
# The cap only guards against an orphaned probe. Combined suites (setup,
# backup and 208's scan/import classes) run past two hours on one device,
# so the cap is 8 hours; the verdict still requires the queue's sentinel.
while not stop.exists() and time.monotonic() - started < 28800:
    for key, needle in groups.items():
        for pid in children(udid, needle):
            seen[key].add(pid)
            files = subprocess.run(['lsof', '-nP', '-p', str(pid)], capture_output=True, text=True).stdout.splitlines()
            if len(files) > 1: readable[key] += 1
            sockets = subprocess.run(['lsof', '-nP', '-i', '-a', '-p', str(pid)], capture_output=True, text=True).stdout.splitlines()
            counts[key] = max(counts[key], max(0, len(sockets)-1))
    samples += 1
    time.sleep(1)
passed = stop.exists() and readable['app'] > 0 and readable['WebContent'] > 0 and sum(counts.values()) == 0
report = {'passed': passed, 'samples': samples, 'maxSockets': counts, 'readableProcessSamples': readable,
          'pids': {key: sorted(value) for key, value in seen.items()}, 'seconds': time.monotonic()-started}
output.write_text(json.dumps(report, indent=2)+'\n')
print(json.dumps(report), flush=True)
raise SystemExit(0 if passed else 1)
