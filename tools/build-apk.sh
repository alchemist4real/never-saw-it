#!/usr/bin/env bash
# Web bundle -> signed release APK, checked, in release/.
#   --split      also build one smaller APK per CPU type
#   --skip-web   use the dist/ that is already there
# Signs with ../never-saw-it-keys/keystore.properties (or $NSI_KEYSTORE_PROPERTIES), else the debug key.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd); cd "$root"

split=0 web=1
for arg in "$@"; do
  case $arg in
    --split) split=1 ;;
    --skip-web) web=0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
tools/android-setup.sh
export NDK_HOME="${NDK_HOME:-$ANDROID_HOME/ndk/28.2.13676358}"
bt="$ANDROID_HOME/build-tools/37.0.0"

[ $web = 0 ] || npm run build
[ -f dist/index.html ] || { echo "dist/index.html is missing" >&2; exit 1; }

# The web bundle is already built, so keep the Tauri CLI from building it again.
build=(npx tauri android build --ci --apk --target aarch64 armv7 x86_64 --config '{"build":{"beforeBuildCommand":""}}')
out=src-tauri/gen/android/app/build/outputs/apk
version=$(node -p "require('./package.json').version")
rm -rf "$out" release; mkdir -p release

"${build[@]}"
cp "$out/universal/release/app-universal-release.apk" "release/never-saw-it-$version.apk"
if [ $split = 1 ]; then
  "${build[@]}" --split-per-abi
  for abi in arm64 arm x86_64; do
    cp "$out/$abi/release/app-$abi-release.apk" "release/never-saw-it-$version-$abi.apk"
  done
fi

for apk in release/*.apk; do
  echo "== $apk"
  "$bt/apksigner" verify --print-certs "$apk" | grep -E 'DN|SHA-256 digest' | grep -v 'public key'
  "$bt/aapt2" dump badging "$apk" | grep -E "^package|dkVersion|^application-label:|native-code|uses-permission"
  "$bt/zipalign" -c -P 16 4 "$apk"
done
(cd release && sha256sum -- *.apk > SHA256SUMS)
ls -l release
