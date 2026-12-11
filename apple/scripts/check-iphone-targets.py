#!/usr/bin/env python3
"""Check resolved Xcode settings, including any xcconfig overrides."""
import json
from pathlib import Path
import subprocess
import sys


TARGETS = {"Evenrota", "EvenrotaTests", "EvenrotaUITests"}


def check_settings(entries):
    targets = {entry["target"]: entry["buildSettings"] for entry in entries}
    errors = []
    for name in sorted(TARGETS):
        settings = targets.get(name)
        if settings is None:
            errors.append(f"missing target {name}")
            continue
        if settings.get("TARGETED_DEVICE_FAMILY") != "1":
            errors.append(f"{name}: TARGETED_DEVICE_FAMILY must be 1 (iPhone)")
        if settings.get("IPHONEOS_DEPLOYMENT_TARGET") != "26.5":
            errors.append(f"{name}: IPHONEOS_DEPLOYMENT_TARGET must be 26.5")
        if name == "Evenrota":
            if settings.get("MARKETING_VERSION") != "1.0":
                errors.append(f"{name}: MARKETING_VERSION must be 1.0")
            for key in (
                "SUPPORTS_MACCATALYST",
                "SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD",
                "SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD",
            ):
                if settings.get(key) != "NO":
                    errors.append(f"{name}: {key} must be NO")
    return errors


def main():
    project = Path(__file__).resolve().parents[1] / "Evenrota.xcodeproj"
    errors = []
    for configuration in ("Debug", "Release"):
        result = subprocess.run(
            [
                "xcodebuild", "-project", str(project), "-alltargets",
                "-configuration", configuration, "-showBuildSettings", "-json",
            ],
            check=True, capture_output=True, text=True,
        )
        errors.extend(
            f"{configuration}: {error}"
            for error in check_settings(json.loads(result.stdout))
        )
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("iPhone-only targets passed (Debug and Release)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
