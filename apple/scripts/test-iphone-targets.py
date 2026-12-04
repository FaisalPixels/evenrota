#!/usr/bin/env python3
import copy
import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location(
    "iphone_targets", Path(__file__).with_name("check-iphone-targets.py")
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class IPhoneTargetsTests(unittest.TestCase):
    def setUp(self):
        self.entries = [
            {
                "target": name,
                "buildSettings": {
                    "TARGETED_DEVICE_FAMILY": "1",
                    "IPHONEOS_DEPLOYMENT_TARGET": "26.5",
                },
            }
            for name in sorted(module.TARGETS)
        ]
        self.entries[0]["buildSettings"].update({
            "MARKETING_VERSION": "1.0",
            "SUPPORTS_MACCATALYST": "NO",
            "SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD": "NO",
            "SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD": "NO",
        })

    def test_accepts_iphone_only_targets(self):
        self.assertEqual(module.check_settings(self.entries), [])

    def test_rejects_wrong_deployment_target_or_version(self):
        for index in range(len(self.entries)):
            with self.subTest(target=self.entries[index]["target"]):
                entries = copy.deepcopy(self.entries)
                entries[index]["buildSettings"]["IPHONEOS_DEPLOYMENT_TARGET"] = "26.0"
                self.assertTrue(module.check_settings(entries))
        entries = copy.deepcopy(self.entries)
        entries[0]["buildSettings"]["MARKETING_VERSION"] = "0.1"
        self.assertTrue(module.check_settings(entries))

    def test_rejects_ipad_for_each_target(self):
        for index in range(len(self.entries)):
            with self.subTest(target=self.entries[index]["target"]):
                entries = copy.deepcopy(self.entries)
                entries[index]["buildSettings"]["TARGETED_DEVICE_FAMILY"] = "1,2"
                self.assertTrue(module.check_settings(entries))

    def test_rejects_enabled_or_missing_compatibility_settings(self):
        for key in self.entries[0]["buildSettings"]:
            if key.startswith("SUPPORTS_"):
                for value in ("YES", None):
                    with self.subTest(key=key, value=value):
                        entries = copy.deepcopy(self.entries)
                        entries[0]["buildSettings"][key] = value
                        self.assertTrue(module.check_settings(entries))

    def test_rejects_missing_target(self):
        self.assertTrue(module.check_settings(self.entries[:-1]))


if __name__ == "__main__":
    unittest.main()
