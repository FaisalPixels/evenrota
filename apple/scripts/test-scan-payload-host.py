#!/usr/bin/env python3
"""Compile the production Swift payload method/serializer verbatim on the host.
Only its bridge endpoint is replaced with capture plumbing; the app bundle
still parses the resulting bytes. --omit-grades mutates that copied method.
This complements, and never substitutes for, device ScanParityTests.
"""
import pathlib, subprocess, sys, platform
root = pathlib.Path(__file__).resolve().parents[2]
mutant = '--omit-grades' in sys.argv
out = root / 'apple/.build-out/208-r7/payload-host'
out.mkdir(parents=True, exist_ok=True)
source = (root / 'apple/Evenrota/Setup/ImportCore.swift').read_text()
start = source.index('    func readRotaBoxes(')
end = source.index('    /// A picked workbook:', start)
method = source[start:end].rstrip()
if mutant:
    lines = method.splitlines()
    assert sum('("grades",' in line for line in lines) == 1
    method = '\n'.join(line for line in lines if '("grades",' not in line)
serializer = (root / 'apple/Evenrota/Setup/SetupCore.swift').read_text()
serializer = serializer[serializer.index('nonisolated indirect enum JSONInput'):serializer.index('/// Where new ids come from.')]
harness = '''import Foundation
''' + serializer + '''
enum HostKind { case readRotaBoxes }
@MainActor final class HostImportCore {
    func call(_ kind: HostKind, _ members: [(String, JSONInput)]) async throws -> Data {
        JSONInput.object(members).data
    }
''' + method + '''
}
@main struct PayloadHost {
    @MainActor static func main() async throws {
        let script = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
        let first = (script["cases"] as! [[String: Any]])[0]
        let pages = try JSONDecoder().decode([ScanPdfPage].self, from: JSONSerialization.data(withJSONObject: first["pages"]!))
        let grades = (script["grades"] as! [[String: Any]]).map { ($0["name"] as! String, $0["isResident"] as! Bool) }
        let payload = try await HostImportCore().readRotaBoxes(pages: pages, grades: grades)
        try payload.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
    }
}
'''
name = 'mutant' if mutant else 'green'
file = out / (name + '.swift'); file.write_text(harness)
exe = out / name
subprocess.run(['xcrun', 'swiftc', '-parse-as-library', '-target', platform.machine()+'-apple-macos26.0', str(file), str(root/'apple/Evenrota/Store/JSONText.swift'), str(root/'apple/Evenrota/Setup/ScanRecognizer.swift'), '-o', str(exe)], check=True, cwd=root)
payload = out / (name + '.json')
subprocess.run([str(exe), 'apple/EvenrotaTests/Fixtures/scan-script.json', str(payload)], check=True, cwd=root)
raise SystemExit(subprocess.call(['npx', 'tsx', 'apple/scripts/scan-host-parity.mts', str(payload)], cwd=root))
