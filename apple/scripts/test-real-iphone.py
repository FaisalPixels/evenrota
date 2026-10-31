#!/usr/bin/env python3
"""Host-only regression checks for device selection and exported gate results."""
import copy
import importlib.util
from pathlib import Path
import unittest
import json
import plistlib
import shlex
import tempfile
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("iphone", Path(__file__).with_name("real-iphone.py"))
iphone = importlib.util.module_from_spec(spec)
spec.loader.exec_module(iphone)


def device(udid="phone", reality="physical", state="connected", kind="iPhone"):
    return {"identifier": "core-" + udid, "properties": {
        "hardware": {"udid": udid, "deviceType": kind, "reality": reality},
        "connection": {"state": state}, "state": {"name": udid}}}


def passing():
    return {"passed": True, "failures": [], "destination": "physical-device", "rows": [
        {"seed": seed, "status": "optimal", "hostAppFootprint": {"peakBytes": 100},
         "solverMemory": {"maxSeenBytes": 65536, "stages": [
             {"stage": name, "beforeBytes": 65536, "afterBytes": 65536, "peakBytes": 65536} for name in iphone.STAGES]},
         "stages": [{"stage": name, "status": "optimal", "wallMs": 100} for name in iphone.STAGES]}
        for seed in iphone.SEEDS]}


class RealIphoneHostTests(unittest.TestCase):
    def test_device_command_runs_once_without_repetition_options(self):
        script = Path(__file__).with_name("real-iphone.sh").read_text().replace("\\\n", " ")
        commands = [shlex.split(line) for line in script.splitlines()
                    if line.startswith("xcodebuild test-without-building ")]
        self.assertEqual(len(commands), 1)
        command = commands[0]
        for option in ("-test-iterations", "-retry-tests-on-failure", "-run-tests-until-failure"):
            self.assertNotIn(option, command)
        self.assertIn("-only-testing:$measurement", command)
        self.assertEqual(command[command.index("-parallel-testing-enabled") + 1], "NO")

    def test_connected_simulator_cannot_satisfy_owner_gate(self):
        doc = {"result": {"devices": [device(reality="simulated")]}}
        for requested in (None, "phone", "core-phone"):
            with self.assertRaises(ValueError):
                iphone.select_device(doc, requested)

    def test_exactly_one_connected_physical_iphone(self):
        doc = {"result": {"devices": [device(), device("sim", reality="simulated"),
                device("ipad", kind="iPad"), device("offline", state="disconnected")]}}
        self.assertEqual(iphone.select_device(doc), "phone")
        self.assertEqual(iphone.select_device(doc, "core-phone"), "phone")

    def test_multiple_phones_need_explicit_choice(self):
        doc = {"result": {"devices": [device(), device("second")]}}
        with self.assertRaises(ValueError):
            iphone.select_device(doc)
        self.assertEqual(iphone.select_device(doc, "second"), "second")

    def test_legacy_devicectl_schema(self):
        doc = {"result": {"devices": [{"identifier": "core", "hardwareProperties": {
            "udid": "phone", "reality": "physical", "deviceType": "iPhone"},
            "connectionProperties": {"tunnelState": "connected"}}]}}
        self.assertEqual(iphone.select_device(doc), "phone")

    def test_unknown_reality_and_no_udid_fail_closed(self):
        for mutation in (lambda d: d["properties"]["hardware"].pop("reality"),
                         lambda d: d["properties"]["hardware"].pop("udid")):
            d = device()
            mutation(d)
            with self.assertRaises(ValueError):
                iphone.select_device({"result": {"devices": [d]}})

    def test_configure_both_xctestrun_formats_and_preserve_environment(self):
        for version in (1, 2):
            target = {"BlueprintName": "EvenrotaTests", "TestBundlePath": "__TESTHOST__/tests",
                      "EnvironmentVariables": {"EXISTING": "keep"}}
            ui = {"BlueprintName": "EvenrotaUITests", "TestBundlePath": "runner"}
            doc = ({"EvenrotaTests": target, "EvenrotaUITests": ui, "__xctestrun_metadata__": {}}
                   if version == 1 else {"TestConfigurations": [{"TestTargets": [target, ui]}]})
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "Evenrota.xctestrun"
                path.write_bytes(plistlib.dumps(doc))
                iphone.configure_xctestrun(directory, "test-revision")
                configured = plistlib.loads(path.read_bytes())
                targets = ([configured["EvenrotaTests"]] if version == 1
                           else configured["TestConfigurations"][0]["TestTargets"])
                self.assertEqual(len(targets), 1)
                self.assertNotIn("EvenrotaUITests", configured)
                self.assertEqual(targets[0]["OnlyTestIdentifiers"], ["WorstSeedTests/testRealIphoneMeasurement"])
                self.assertEqual(targets[0]["EnvironmentVariables"], {
                    "EXISTING": "keep", "EVENROTA_IPHONE_MEASURE": "1", "EVENROTA_MEASURE_REVISION": "test-revision"})

    def test_exports_named_attachments_and_rejects_a_partial_result(self):
        for result in (passing(), {**passing(), "rows": []}):
            with tempfile.TemporaryDirectory() as directory:
                attachments = Path(directory) / "attachments"
                attachments.mkdir()
                (attachments / "data.json").write_text(json.dumps(result))
                (attachments / "human.txt").write_text("measurement summary")
                (attachments / "manifest.json").write_text(json.dumps([{
                    "testIdentifier": "WorstSeedTests/testRealIphoneMeasurement()", "attachments": [
                        {"suggestedHumanReadableName": "real-iphone.json_1_UUID.json", "exportedFileName": "data.json"},
                        {"suggestedHumanReadableName": "real-iphone-summary.txt_1_UUID.txt", "exportedFileName": "human.txt"}]}]))
                with patch.object(iphone.subprocess, "run"), patch("builtins.print"):
                    if result["rows"]:
                        iphone.export_attachments("unused.xcresult", directory)
                    else:
                        with self.assertRaises(ValueError):
                            iphone.export_attachments("unused.xcresult", directory)
                self.assertEqual(json.loads((Path(directory) / "real-iphone.json").read_text()), result)
                self.assertEqual((Path(directory) / "real-iphone-summary.txt").read_text(), "measurement summary")

    def test_all_ten_seeds_pass(self):
        self.assertEqual(iphone.validate_measurement(passing()), [])

    def test_time_limit_missing_stage_and_partial_run_fail(self):
        for mutation in (lambda x: x["rows"][8]["stages"][2].update(status="time-limit"),
                         lambda x: x["rows"][0]["stages"].pop(),
                         lambda x: x["rows"].pop(),
                         lambda x: x.update(destination="simulator"),
                         lambda x: x["rows"][0].update(hostAppFootprint={"peakBytes": None}),
                         lambda x: x.update(passed=False),
                         lambda x: x["rows"][0].pop("solverMemory"),
                         lambda x: x["rows"][0]["solverMemory"]["stages"][2].update(afterBytes=0),
                         lambda x: x["rows"][0]["solverMemory"].update(maxSeenBytes=1),
                         lambda x: x["rows"][0]["stages"][0].update(wallMs=float("nan"))):
            result = copy.deepcopy(passing())
            mutation(result)
            self.assertTrue(iphone.validate_measurement(result))


if __name__ == "__main__":
    unittest.main()
