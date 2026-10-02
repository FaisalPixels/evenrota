// Option B's measurement and capability harness, driven by launch arguments:
//   -autorun full       capabilities 1–7, identical Calls, the UI journey, exports, scan stub
//   -autorun relaunch   IndexedDB after a relaunch, then the rota-import file input
//   -autorun measure    start-up to engine-ready, cold and warm solves (with -runLabel n)
//   -autorun uitest     stops on the rota-import file step for the XCUITest
// Writes results-<label>.json into Documents, then exits (except uitest).
import Foundation

struct AutoRunB {
    let shell: WebShell
    let mode: String

    func resource(_ name: String) -> String {
        try! String(contentsOf: Bundle.main.resourceURL!.appendingPathComponent("shared/\(name)"), encoding: .utf8)
    }

    var workerURL: String {
        let assets = Bundle.main.resourceURL!.appendingPathComponent("web-root/assets")
        let name = (try? FileManager.default.contentsOfDirectory(atPath: assets.path))?.first { $0.hasPrefix("engine.worker-") && $0.hasSuffix(".js") } ?? "missing"
        return "/assets/\(name)"
    }

    /// The web build's own engine worker, driven through its real protocol (protocol.ts).
    static let workerJS = """
    const S = window.__spikeEngine ??= {};
    if (!S.worker) {
      S.worker = new Worker(workerUrl, { type: 'module' });
      S.next = 1;
      S.call = (msg) => new Promise((resolve, reject) => {
        const id = S.next++;
        const onMessage = (e) => { if (e.data.id !== id) return; S.worker.removeEventListener('message', onMessage); e.data.ok ? resolve(e.data.result) : reject(new Error(e.data.error)); };
        S.worker.addEventListener('message', onMessage);
        S.worker.onerror = (e) => reject(new Error('worker error: ' + e.message));
        S.worker.postMessage({ ...msg, id });
      });
    }
    """

    func warmup() async throws -> Double {
        let r = try await shell.js(Self.workerJS + "const t0 = performance.now(); await S.call({ kind: 'warmup' }); return performance.now() - t0;", ["workerUrl": workerURL])
        return r as? Double ?? -1
    }

    func generate(_ input: String) async throws -> (ms: Double, canonical: String) {
        let r = try await shell.js(Self.workerJS + """
            const { canonicalResult } = await import('/__spike/canonical.mjs');
            const t0 = performance.now();
            const result = await S.call({ kind: 'generate', input: JSON.parse(input) });
            return { ms: performance.now() - t0, canonical: canonicalResult(result) };
            """, ["workerUrl": workerURL, "input": input]) as? [String: Any]
        return (r?["ms"] as? Double ?? -1, r?["canonical"] as? String ?? "")
    }

    static let idbJS = """
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    if (!dbs.some((d) => d.name === 'keyval-store')) return { departments: 0, databases: dbs.map((d) => d.name) };
    const db = await new Promise((res, rej) => { const r = indexedDB.open('keyval-store'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    if (!db.objectStoreNames.contains('keyval')) { db.close(); return { departments: 0, stores: [...db.objectStoreNames] }; }
    const v = await new Promise((res, rej) => { const r = db.transaction('keyval').objectStore('keyval').get('rota:state'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    db.close();
    if (!v) return { departments: 0 };
    return { departments: v.departments.length, names: v.departments.map((d) => d.department.name), saveVersion: v.saveVersion,
             revisions: v.departments.map((d) => Object.values(d.months).reduce((n, m) => n + m.revisions.length, 0)) };
    """

    static let envJS = """
    const bc = await new Promise((resolve) => {
      if (typeof BroadcastChannel !== 'function') return resolve('missing');
      const a = new BroadcastChannel('spike-probe'), b = new BroadcastChannel('spike-probe');
      const timer = setTimeout(() => resolve('no message'), 2000);
      b.onmessage = (e) => { clearTimeout(timer); a.close(); b.close(); resolve('received ' + e.data); };
      a.postMessage('ping');
    });
    let uuid = 'missing';
    try { uuid = crypto.randomUUID(); } catch (e) { uuid = 'threw: ' + e.message; }
    return { origin: location.origin, secureContext: isSecureContext, randomUUID: uuid, broadcastChannel: bc,
             indexedDB: typeof indexedDB, moduleWorker: typeof Worker, webAssembly: typeof WebAssembly, userAgent: navigator.userAgent };
    """

    func waitDownload(_ suffix: String, after count: Int, timeout: Double = 60) async -> [String: Any]? {
        let t0 = Date()
        while Date().timeIntervalSince(t0) < timeout {
            if let d = shell.downloads.dropFirst(count).first(where: { ($0["name"] as? String)?.hasSuffix(suffix) == true }) { return d }
            try? await Task.sleep(for: .milliseconds(100))
        }
        return nil
    }

    func step(_ out: inout [String: Any], _ key: String, _ body: () async throws -> Any) async {
        do { out[key] = try await body() } catch { out[key] = ["error": "\(error)"] }
    }

    func run() async {
        let label = UserDefaults.standard.string(forKey: "runLabel") ?? mode
        var out: [String: Any] = ["option": "B", "mode": mode, "label": label]
        let sampler = PeakSampler()
        sampler.start()
        SpikeLog.writeText("solving", to: "phase-\(label).txt")
        switch mode {
        case "measure":
            await step(&out, "warmupMs") { try await warmup() }
            out["startupToReadyMs"] = Metrics.ms(since: Metrics.processStart())
            let july = resource("fixture-july.json")
            await step(&out, "cold") { let g = try await generate(july); SpikeLog.writeText(g.canonical, to: "B-none-\(label).json"); return g.ms }
            await step(&out, "warm") { let g = try await generate(july); return ["ms": g.ms, "same": g.canonical == (try? String(contentsOf: SpikeLog.documents.appendingPathComponent("B-none-\(label).json"), encoding: .utf8))] }
        case "full":
            await step(&out, "env") { try await shell.js(Self.envJS) ?? NSNull() }
            await step(&out, "idbBefore") { try await shell.js(Self.idbJS) ?? NSNull() }
            let july = resource("fixture-july.json")
            await step(&out, "warmupMs") { try await warmup() }
            await step(&out, "generateNoneMs") { let g = try await generate(july); SpikeLog.writeText(g.canonical, to: "B-none.json"); return g.ms }
            var seeded = try! JSONSerialization.jsonObject(with: Data(july.utf8)) as! [String: Any]
            seeded["options"] = ["seed": 1]
            let seededText = String(decoding: try! JSONSerialization.data(withJSONObject: seeded), as: UTF8.self)
            await step(&out, "generateSeed1Ms") { let g = try await generate(seededText); SpikeLog.writeText(g.canonical, to: "B-1.json"); return g.ms }

            // The UI journey, as the web e2e does it: sample, Generate, Publish (the automatic backup download).
            await step(&out, "uiJourney") {
                let r = try await shell.js("""
                    const s = window.__spike;
                    s.button('Try a sample department').click();
                    await s.waitFor(() => location.pathname === '/rota/2026-04', 30000, 'rota page');
                    await s.waitFor(() => s.testId('save-status')?.textContent === 'All changes saved', 30000, 'saved');
                    const t0 = performance.now();
                    s.testId('generate').click();
                    await s.waitFor(() => s.testId('generating-indicator'), 15000, 'indicator');
                    await s.waitFor(() => !s.testId('generating-indicator'), 120000, 'generated');
                    await s.waitFor(() => s.testId('status-counts')?.textContent.includes('0 empty Slots · 0 Strict breaks'), 30000, 'counts');
                    const generateMs = performance.now() - t0;
                    await s.waitFor(() => s.testId('save-status')?.textContent === 'All changes saved', 30000, 'saved 2');
                    s.testId('publish').click();
                    await s.waitFor(() => s.testId('publish-confirm'), 10000, 'publish dialog');
                    s.testId('publish-confirm').click();
                    await s.waitFor(() => s.testId('published-badge'), 30000, 'published');
                    return { generateMs, status: s.testId('rota-status')?.textContent, counts: s.testId('status-counts')?.textContent };
                    """)
                return r ?? NSNull()
            }
            out["backupDownload"] = await waitDownload(".json", after: 0) ?? NSNull()
            try? await Task.sleep(for: .seconds(3))
            out["sharePresented"] = shell.sharePresented
            await shell.dismissPresented()
            shell.presentShareSheet = false
            for (id, suffix) in [("export-pdf", ".pdf"), ("export-excel", ".xlsx"), ("export-html", ".html")] {
                let before = shell.downloads.count
                await step(&out, "click-\(id)") { try await shell.js("const el = window.__spike.testId(id); if (!el) throw new Error('no ' + id); el.click(); return true;", ["id": id]) ?? NSNull() }
                out[id] = await waitDownload(suffix, after: before) ?? NSNull()
            }
            await step(&out, "scanBridge") { try await shell.js("return await window.webkit.messageHandlers.scan.postMessage({});") ?? NSNull() }
            await step(&out, "probeBlocked") { try await shell.js("try { await fetch('https://blocked.invalid/probe'); return 'fetched'; } catch (e) { return 'blocked: ' + e.message; }") ?? NSNull() }
            await step(&out, "idbAfter") { try await shell.js(Self.idbJS) ?? NSNull() }
        case "relaunch", "uitest":
            await step(&out, "idbAfterRelaunch") { try await shell.js(Self.idbJS) ?? NSNull() }
            await step(&out, "homeShowsSample") { try await shell.js("await window.__spike.waitFor(() => document.body.innerText.includes('Sample department'), 15000, 'home'); return true;") ?? NSNull() }
            await step(&out, "toFileStep") {
                try await shell.js("""
                    const s = window.__spike;
                    s.fill(s.byLabel('Name'), 'Spike Import Surgery');
                    s.button('Create department').click();
                    await s.waitFor(() => location.pathname.startsWith('/setup'), 15000, 'setup');
                    await s.waitFor(() => s.button('Start from an existing rota'), 15000, 'start button');
                    s.button('Start from an existing rota').click();
                    const input = await s.waitFor(() => document.querySelector('input[type=file][accept=".xlsx,.pdf"]'), 15000, 'file input');
                    return { accept: input.accept, multiple: input.multiple };
                    """) ?? NSNull()
            }
            if mode == "uitest" { SpikeLog.writeText("ready", to: "phase-uitest.txt"); return }
            await step(&out, "fileInputInjected") {
                try await shell.js("""
                    const s = window.__spike;
                    const input = document.querySelector('input[type=file][accept=".xlsx,.pdf"]');
                    const blob = await (await fetch('/__inputs/april-2026.xlsx')).blob();
                    const dt = new DataTransfer();
                    dt.items.add(new File([blob], 'april-2026.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
                    input.files = dt.files;
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                    await s.waitFor(() => document.body.innerText.includes('2026-04:'), 30000, 'parsed');
                    return document.body.innerText.split('\\n').find((l) => l.includes('2026-04:'));
                    """) ?? NSNull()
            }
        default:
            out["error"] = "unknown mode"
        }
        out["peakAppFootprintBytes"] = sampler.stop()
        out["downloads"] = shell.downloads
        out["log"] = SpikeLog.shared.events.filter { ($0["type"] as? String) != "scheme-served" }
        out["schemeServed"] = SpikeLog.shared.events.filter { ($0["type"] as? String) == "scheme-served" }.count
        out["nonAppSchemeRequests"] = SpikeLog.shared.events.compactMap { $0["url"] as? String }.filter { !$0.hasPrefix("\(WebShell.scheme)://") }
        SpikeLog.write(out, to: "results-\(label).json")
        SpikeLog.writeText("done", to: "phase-\(label).txt")
        try? await Task.sleep(for: .milliseconds(300))
        exit(0)
    }
}
