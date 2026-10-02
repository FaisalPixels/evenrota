#!/bin/sh
# Plan 203 option C: builds HiGHS (MIT) as a static library for iOS device
# and simulator (arm64) with CMake, and wraps it as HiGHS.xcframework.
# Everything lands in spikes/apple/.build-out/C (git-ignored); nothing is committed.
#
#   spikes/apple/C-native/build-highs.sh            # default compiler flags
#   FP_CONTRACT=off spikes/apple/C-native/build-highs.sh   # variant: no fused multiply-add
#
# The version is the one the `highs` npm package 1.15.3 bundles: HiGHS 1.15.1,
# git hash 04024d7 (read from the wasm with Highs_version/Highs_githash).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$here/.." && pwd)/.build-out/C
src="$out/highs-src"
tag=v1.15.1
expect=04024d7
mkdir -p "$out"
if [ ! -d "$src/.git" ]; then
  git clone --quiet --depth 1 --branch "$tag" https://github.com/ERGO-Code/HiGHS.git "$src"
fi
got=$(git -C "$src" rev-parse --short=7 HEAD)
[ "$got" = "$expect" ] || { echo "error: HiGHS source is $got, expected $expect"; exit 1; }

variant=${FP_CONTRACT:-default}
flags=""
[ "$variant" = off ] && flags="-ffp-contract=off"
jobs=$(sysctl -n hw.ncpu)

for sdk in iphoneos iphonesimulator; do
  b="$out/build-$variant-$sdk"
  cmake -S "$src" -B "$b" -G "Unix Makefiles" \
    -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=$sdk -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DCMAKE_OSX_DEPLOYMENT_TARGET=26.0 -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_C_FLAGS="$flags" -DCMAKE_CXX_FLAGS="$flags" \
    -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTING=OFF -DBUILD_EXAMPLES=OFF -DBUILD_CXX_EXE=OFF \
    -DBUILD_SHARED_EXTRAS_LIB=OFF -DZLIB=OFF -DFAST_BUILD=ON \
    -DCMAKE_INSTALL_PREFIX="$b/install" >"$b.configure.log" 2>&1 || { tail -30 "$b.configure.log"; exit 1; }
  cmake --build "$b" --parallel "$jobs" >"$b.build.log" 2>&1 || { tail -30 "$b.build.log"; exit 1; }
  cmake --install "$b" >/dev/null
  # One static archive: libhighs plus the built-in extras it calls.
  libtool -static -o "$b/install/libhighs-all.a" "$b/install/lib/libhighs.a" "$b/install/lib/libhighs_extras.a" 2>/dev/null
  # Swift reaches HiGHS through its C API; a module map makes it importable as CHiGHS.
  inc="$b/install/include/highs"
  cat > "$inc/module.modulemap" <<MAP
module CHiGHS {
  header "interfaces/highs_c_api.h"
  link "c++"
  export *
}
MAP
done

fw="$out/HiGHS.xcframework"
[ "$variant" = off ] && fw="$out/HiGHS-fpcontract-off.xcframework"
rm -rf "$fw"
xcodebuild -create-xcframework \
  -library "$out/build-$variant-iphoneos/install/libhighs-all.a" -headers "$out/build-$variant-iphoneos/install/include/highs" \
  -library "$out/build-$variant-iphonesimulator/install/libhighs-all.a" -headers "$out/build-$variant-iphonesimulator/install/include/highs" \
  -output "$fw" >/dev/null
du -sh "$fw" "$out/build-$variant-iphoneos/install/libhighs-all.a"
