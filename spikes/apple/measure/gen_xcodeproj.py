#!/usr/bin/env python3
"""Writes the spike's minimal Xcode projects (plan 203), so no project
generator needs installing. Each project uses Xcode 16+ synchronized folders:
every file in a listed folder is part of the target.

  python3 spikes/apple/measure/gen_xcodeproj.py

Throwaway: plan 204 starts a fresh project under apple/.
"""
import hashlib
import os

HERE = os.path.dirname(os.path.abspath(__file__))
APPLE = os.path.dirname(HERE)


def oid(*parts):
    return hashlib.sha1("|".join(parts).encode()).hexdigest()[:24].upper()


def q(s):
    if s and all(c.isalnum() or c in "._/$" for c in s):
        return s
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def settings_block(d, indent):
    pad = "\t" * indent
    out = []
    for k in sorted(d):
        v = d[k]
        if isinstance(v, list):
            out.append(f"{pad}{k} = (\n" + "".join(f"{pad}\t{q(x)},\n" for x in v) + f"{pad});")
        else:
            out.append(f"{pad}{k} = {q(str(v))};")
    return "\n".join(out)


PROJECT_COMMON = {
    "ALWAYS_SEARCH_USER_PATHS": "NO",
    "CLANG_ENABLE_MODULES": "YES",
    "CLANG_ENABLE_OBJC_ARC": "YES",
    "ENABLE_STRICT_OBJC_MSGSEND": "YES",
    "ENABLE_USER_SCRIPT_SANDBOXING": "NO",
    "GCC_C_LANGUAGE_STANDARD": "gnu17",
    "IPHONEOS_DEPLOYMENT_TARGET": "26.0",
    "SDKROOT": "iphoneos",
    "SWIFT_VERSION": "6.0",
    "SWIFT_DEFAULT_ACTOR_ISOLATION": "MainActor",
    "SWIFT_APPROACHABLE_CONCURRENCY": "YES",
    "STRING_CATALOG_GENERATE_SYMBOLS": "NO",
}
PROJECT_DEBUG = {**PROJECT_COMMON, "DEBUG_INFORMATION_FORMAT": "dwarf", "ENABLE_TESTABILITY": "YES",
                 "GCC_OPTIMIZATION_LEVEL": "0", "ONLY_ACTIVE_ARCH": "YES",
                 "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "DEBUG $(inherited)", "SWIFT_OPTIMIZATION_LEVEL": "-Onone"}
PROJECT_RELEASE = {**PROJECT_COMMON, "DEBUG_INFORMATION_FORMAT": "dwarf-with-dsym", "ENABLE_NS_ASSERTIONS": "NO",
                   "SWIFT_COMPILATION_MODE": "wholemodule", "SWIFT_OPTIMIZATION_LEVEL": "-O", "VALIDATE_PRODUCT": "YES"}


def write_project(name, targets, schemes):
    """targets: list of dicts with name, kind ('app'|'unit'|'ui'), folders, settings, script, frameworks, host."""
    proj_dir = os.path.join(APPLE, name["dir"], name["project"] + ".xcodeproj")
    os.makedirs(os.path.join(proj_dir, "xcshareddata", "xcschemes"), exist_ok=True)
    P = name["project"]
    objs = {}
    main_children = []
    groups = {}
    for t in targets:
        for f in t["folders"]:
            if f not in groups:
                gid = oid(P, "group", f)
                groups[f] = gid
                objs[gid] = ("PBXFileSystemSynchronizedRootGroup", f"\t\t{gid} = {{\n\t\t\tisa = PBXFileSystemSynchronizedRootGroup;\n\t\t\tpath = {q(f)};\n\t\t\tsourceTree = \"<group>\";\n\t\t}};")
                main_children.append(gid)
    fw_refs = {}
    for t in targets:
        for fw in t.get("frameworks", []):
            if fw not in fw_refs:
                rid = oid(P, "fwref", fw)
                fw_refs[fw] = rid
                objs[rid] = ("PBXFileReference", f"\t\t{rid} = {{isa = PBXFileReference; lastKnownFileType = wrapper.xcframework; name = {q(os.path.basename(fw))}; path = {q(fw)}; sourceTree = \"<group>\"; }};")
                main_children.append(rid)
    products = []
    target_ids = []
    for t in targets:
        tn = t["name"]
        tid = oid(P, "target", tn)
        target_ids.append(tid)
        t["id"] = tid
        ext = {"app": "app", "unit": "xctest", "ui": "xctest"}[t["kind"]]
        ptype = {"app": "com.apple.product-type.application", "unit": "com.apple.product-type.bundle.unit-test",
                 "ui": "com.apple.product-type.bundle.ui-testing"}[t["kind"]]
        prod = oid(P, "product", tn)
        t["product"] = prod
        t["product_name"] = f"{tn}.{ext}"
        products.append(prod)
        ftype = {"app": "wrapper.application", "unit": "wrapper.cfbundle", "ui": "wrapper.cfbundle"}[t["kind"]]
        objs[prod] = ("PBXFileReference", f"\t\t{prod} = {{isa = PBXFileReference; explicitFileType = {ftype}; includeInIndex = 0; path = {q(t['product_name'])}; sourceTree = BUILT_PRODUCTS_DIR; }};")
        phases = []
        src = oid(P, "sources", tn)
        objs[src] = ("PBXSourcesBuildPhase", f"\t\t{src} = {{\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};")
        phases.append(src)
        fwp = oid(P, "frameworks", tn)
        files = []
        for fw in t.get("frameworks", []):
            bid = oid(P, "fwbuild", tn, fw)
            objs[bid] = ("PBXBuildFile", f"\t\t{bid} = {{isa = PBXBuildFile; fileRef = {fw_refs[fw]}; }};")
            files.append(bid)
        objs[fwp] = ("PBXFrameworksBuildPhase", f"\t\t{fwp} = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n" + "".join(f"\t\t\t\t{f},\n" for f in files) + "\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};")
        phases.append(fwp)
        res = oid(P, "resources", tn)
        objs[res] = ("PBXResourcesBuildPhase", f"\t\t{res} = {{\n\t\t\tisa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};")
        phases.append(res)
        if t.get("script"):
            sid = oid(P, "script", tn)
            objs[sid] = ("PBXShellScriptBuildPhase", f"\t\t{sid} = {{\n\t\t\tisa = PBXShellScriptBuildPhase;\n\t\t\talwaysOutOfDate = 1;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\tinputPaths = (\n\t\t\t);\n\t\t\tname = {q('Copy spike resources')};\n\t\t\toutputPaths = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t\tshellPath = /bin/sh;\n\t\t\tshellScript = {q(t['script'])};\n\t\t}};")
            phases.append(sid)
        deps = []
        if t.get("host"):
            host = next(x for x in targets if x["name"] == t["host"])
            proxy = oid(P, "proxy", tn)
            dep = oid(P, "dep", tn)
            objs[proxy] = ("PBXContainerItemProxy", f"\t\t{proxy} = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {oid(P, 'project')};\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {host['id']};\n\t\t\tremoteInfo = {q(host['name'])};\n\t\t}};")
            objs[dep] = ("PBXTargetDependency", f"\t\t{dep} = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {host['id']};\n\t\t\ttargetProxy = {proxy};\n\t\t}};")
            deps.append(dep)
        confs = []
        for cname in ("Debug", "Release"):
            cid = oid(P, "tconf", tn, cname)
            s = dict(t["settings"])
            objs[cid] = ("XCBuildConfiguration", f"\t\t{cid} = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n{settings_block(s, 4)}\n\t\t\t}};\n\t\t\tname = {cname};\n\t\t}};")
            confs.append(cid)
        clist = oid(P, "tconflist", tn)
        objs[clist] = ("XCConfigurationList", f"\t\t{clist} = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n" + "".join(f"\t\t\t\t{c},\n" for c in confs) + "\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};")
        gids = [groups[f] for f in t["folders"]]
        objs[tid] = ("PBXNativeTarget", f"\t\t{tid} = {{\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = {clist};\n\t\t\tbuildPhases = (\n" + "".join(f"\t\t\t\t{p},\n" for p in phases) + "\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n" + "".join(f"\t\t\t\t{d},\n" for d in deps) + "\t\t\t);\n\t\t\tfileSystemSynchronizedGroups = (\n" + "".join(f"\t\t\t\t{g},\n" for g in gids) + f"\t\t\t);\n\t\t\tname = {q(tn)};\n\t\t\tproductName = {q(tn)};\n\t\t\tproductReference = {prod};\n\t\t\tproductType = {q(ptype)};\n\t\t}};")
    prod_group = oid(P, "products")
    objs[prod_group] = ("PBXGroup", f"\t\t{prod_group} = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n" + "".join(f"\t\t\t\t{p},\n" for p in products) + "\t\t\t);\n\t\t\tname = Products;\n\t\t\tsourceTree = \"<group>\";\n\t\t};")
    main_group = oid(P, "main")
    objs[main_group] = ("PBXGroup", f"\t\t{main_group} = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n" + "".join(f"\t\t\t\t{c},\n" for c in main_children + [prod_group]) + "\t\t\t);\n\t\t\tsourceTree = \"<group>\";\n\t\t};")
    pconfs = []
    for cname, s in (("Debug", PROJECT_DEBUG), ("Release", PROJECT_RELEASE)):
        cid = oid(P, "pconf", cname)
        objs[cid] = ("XCBuildConfiguration", f"\t\t{cid} = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n{settings_block(s, 4)}\n\t\t\t}};\n\t\t\tname = {cname};\n\t\t}};")
        pconfs.append(cid)
    plist = oid(P, "pconflist")
    objs[plist] = ("XCConfigurationList", f"\t\t{plist} = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n" + "".join(f"\t\t\t\t{c},\n" for c in pconfs) + "\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};")
    proj = oid(P, "project")
    attrs = "".join(f"\t\t\t\t\t{t['id']} = {{\n\t\t\t\t\t\tCreatedOnToolsVersion = 27.0;\n" + (f"\t\t\t\t\t\tTestTargetID = {next(x for x in targets if x['name'] == t['host'])['id']};\n" if t.get('host') else "") + "\t\t\t\t\t};\n" for t in targets)
    objs[proj] = ("PBXProject", f"\t\t{proj} = {{\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {{\n\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 2700;\n\t\t\t\tLastUpgradeCheck = 2700;\n\t\t\t\tTargetAttributes = {{\n{attrs}\t\t\t\t}};\n\t\t\t}};\n\t\t\tbuildConfigurationList = {plist};\n\t\t\tdevelopmentRegion = en;\n\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t);\n\t\t\tmainGroup = {main_group};\n\t\t\tminimizedProjectReferenceProxies = 1;\n\t\t\tpreferredProjectObjectVersion = 77;\n\t\t\tproductRefGroup = {prod_group};\n\t\t\tprojectDirPath = \"\";\n\t\t\tprojectRoot = \"\";\n\t\t\ttargets = (\n" + "".join(f"\t\t\t\t{t},\n" for t in target_ids) + "\t\t\t);\n\t\t};")
    by_isa = {}
    for k, (isa, text) in objs.items():
        by_isa.setdefault(isa, []).append((k, text))
    body = []
    for isa in sorted(by_isa):
        body.append(f"\n/* Begin {isa} section */")
        for _, text in sorted(by_isa[isa]):
            body.append(text)
        body.append(f"/* End {isa} section */")
    pbx = "// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 77;\n\tobjects = {\n" + "\n".join(body) + f"\n\t}};\n\trootObject = {proj};\n}}\n"
    with open(os.path.join(proj_dir, "project.pbxproj"), "w") as f:
        f.write(pbx)
    for sch in schemes:
        build_t = next(x for x in targets if x["name"] == sch["build"])
        test_ts = [next(x for x in targets if x["name"] == n) for n in sch.get("tests", [])]
        def ref(t):
            return f'<BuildableReference BuildableIdentifier = "primary" BlueprintIdentifier = "{t["id"]}" BuildableName = "{t["product_name"]}" BlueprintName = "{t["name"]}" ReferencedContainer = "container:{P}.xcodeproj"></BuildableReference>'
        testables = "".join(f'<TestableReference skipped = "NO">{ref(t)}</TestableReference>' for t in test_ts)
        runnable = f'<BuildableProductRunnable runnableDebuggingMode = "0">{ref(build_t)}</BuildableProductRunnable>' if build_t["kind"] == "app" else ""
        xml = f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "2700" version = "1.7">
<BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES"><BuildActionEntries>
<BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">{ref(build_t)}</BuildActionEntry>
</BuildActionEntries></BuildAction>
<TestAction buildConfiguration = "{sch.get('test_config', 'Debug')}" selectedDebuggerIdentifier = "" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv = "YES"><Testables>{testables}</Testables></TestAction>
<LaunchAction buildConfiguration = "Debug" launchStyle = "0" useCustomWorkingDirectory = "NO" ignoresPersistentStateOnLaunch = "NO" debugDocumentVersioning = "YES" allowLocationSimulation = "YES">{runnable}</LaunchAction>
<ProfileAction buildConfiguration = "Release" shouldUseLaunchSchemeArgsEnv = "YES">{runnable}</ProfileAction>
<AnalyzeAction buildConfiguration = "Debug"></AnalyzeAction>
<ArchiveAction buildConfiguration = "Release" revealArchiveInOrganizer = "YES"></ArchiveAction>
</Scheme>
'''
        with open(os.path.join(proj_dir, "xcshareddata", "xcschemes", sch["name"] + ".xcscheme"), "w") as f:
            f.write(xml)
    print("wrote", proj_dir)


def app_settings(bundle_id, display, extra=None):
    s = {
        "CODE_SIGN_STYLE": "Automatic",
        "CODE_SIGN_IDENTITY": "-",
        "CURRENT_PROJECT_VERSION": "1",
        "GENERATE_INFOPLIST_FILE": "YES",
        "INFOPLIST_KEY_CFBundleDisplayName": display,
        "INFOPLIST_KEY_UIApplicationSceneManifest_Generation": "YES",
        "INFOPLIST_KEY_UILaunchScreen_Generation": "YES",
        "INFOPLIST_KEY_UISupportedInterfaceOrientations": "UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight",
        "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad": "UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight",
        "MARKETING_VERSION": "0.1",
        "PRODUCT_BUNDLE_IDENTIFIER": bundle_id,
        "PRODUCT_NAME": "$(TARGET_NAME)",
        "TARGETED_DEVICE_FAMILY": "1,2",
        "SWIFT_EMIT_LOC_STRINGS": "NO",
    }
    s.update(extra or {})
    return s


COPY_A = 'set -e\nSPIKE="${PROJECT_DIR}/.."\nDEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"\ntest -f "$SPIKE/.build-out/A-core/core.js" || { echo "error: run spikes/apple/A-hybrid/core/build-core.sh first"; exit 1; }\nrm -rf "$DEST/core" "$DEST/shared"\nmkdir -p "$DEST/core" "$DEST/shared"\ncp "$SPIKE/.build-out/A-core/"* "$DEST/core/"\ncp "$SPIKE/shared/"*.json "$DEST/shared/"\n'
COPY_B = 'set -e\nSPIKE="${PROJECT_DIR}/.."\nDEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"\ntest -f "$SPIKE/.build-out/web-root/index.html" || { echo "error: build the web app into spikes/apple/.build-out/web-root first"; exit 1; }\nrm -rf "$DEST/web-root" "$DEST/spike" "$DEST/shared"\nmkdir -p "$DEST/spike" "$DEST/shared"\ncp -R "$SPIKE/.build-out/web-root" "$DEST/web-root"\ncp "$SPIKE/shared/canonical.mjs" "$DEST/spike/"\ncp "$SPIKE/shared/"*.json "$DEST/shared/"\nrm -rf "$DEST/inputs"\nmkdir -p "$DEST/inputs"\ncp "$SPIKE/.build-out/B-inputs/"* "$DEST/inputs/"\n'

write_project({"dir": "A-hybrid", "project": "SpikeA"}, [
    {"name": "SpikeA", "kind": "app", "folders": ["App", "../common"], "script": COPY_A,
     "settings": app_settings("app.evenrota.spike.a", "Evenrota Spike A")},
], [{"name": "SpikeA", "build": "SpikeA"}])

write_project({"dir": "B-shell", "project": "SpikeB"}, [
    {"name": "SpikeB", "kind": "app", "folders": ["App", "../common"], "script": COPY_B,
     "settings": app_settings("app.evenrota.spike.b", "Evenrota Spike B", {
         "INFOPLIST_KEY_NSCameraUsageDescription": "The spike checks that the document camera can be called.",
         "INFOPLIST_KEY_UIFileSharingEnabled": "YES",
         "INFOPLIST_KEY_LSSupportsOpeningDocumentsInPlace": "YES",
     })},
    {"name": "SpikeBUITests", "kind": "ui", "folders": ["UITests"], "host": "SpikeB",
     "settings": {"CODE_SIGN_STYLE": "Automatic", "CODE_SIGN_IDENTITY": "-", "GENERATE_INFOPLIST_FILE": "YES",
                  "PRODUCT_BUNDLE_IDENTIFIER": "app.evenrota.spike.b.uitests", "PRODUCT_NAME": "$(TARGET_NAME)",
                  "TARGETED_DEVICE_FAMILY": "1,2", "TEST_TARGET_NAME": "SpikeB", "SWIFT_DEFAULT_ACTOR_ISOLATION": "nonisolated"}},
], [{"name": "SpikeB", "build": "SpikeB", "tests": ["SpikeBUITests"]}])

write_project({"dir": "C-native", "project": "SpikeC"}, [
    {"name": "SpikeCTests", "kind": "unit", "folders": ["Tests"],
     "frameworks": ["../.build-out/C/HiGHS.xcframework"],
     "settings": {"CODE_SIGN_STYLE": "Automatic", "CODE_SIGN_IDENTITY": "-", "GENERATE_INFOPLIST_FILE": "YES",
                  "PRODUCT_BUNDLE_IDENTIFIER": "app.evenrota.spike.c.tests", "PRODUCT_NAME": "$(TARGET_NAME)",
                  "TARGETED_DEVICE_FAMILY": "1,2", "OTHER_LDFLAGS": "-lc++", "ARCHS": "arm64", "SWIFT_DEFAULT_ACTOR_ISOLATION": "nonisolated",
                  "SPIKE_LP_DIR": "$(PROJECT_DIR)/../.build-out/lp"}},
], [{"name": "SpikeCTests", "build": "SpikeCTests", "tests": ["SpikeCTests"], "test_config": "Release"}])
