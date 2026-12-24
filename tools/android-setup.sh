#!/usr/bin/env bash
# Installs everything `tauri android build` needs. Safe to run again: finished steps are skipped.
#   ANDROID_HOME  where the SDK goes (default /opt/android-sdk)
set -euo pipefail

export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
TOOLS_BUILD=14742923            # command-line tools revision, from developer.android.com/studio
PLATFORM="platforms;android-37.0"
BUILD_TOOLS="build-tools;37.0.0"
NDK_VERSION="28.2.13676358"     # r28 aligns .so segments to 16 KB, which Android 15+ devices require
RUST_TARGETS=(aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android)

need() { command -v "$1" >/dev/null || { echo "missing: $1" >&2; exit 1; }; }
need java; need curl; need unzip; need rustup

java_major=$(java -XshowSettings:properties -version 2>&1 | sed -n 's/.*java.specification.version = //p')
[ "$java_major" -ge 17 ] || { echo "JDK 17 or newer required, found $java_major" >&2; exit 1; }

sdkmanager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$sdkmanager" ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/tools.zip" \
    "https://dl.google.com/android/repository/commandlinetools-linux-${TOOLS_BUILD}_latest.zip"
  unzip -q "$tmp/tools.zip" -d "$tmp"
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  rm -rf "$ANDROID_HOME/cmdline-tools/latest"
  mv "$tmp/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi

# sdkmanager has its own proxy flags and does not reliably follow the JVM ones.
proxy=()
if [ -n "${HTTPS_PROXY:-}" ]; then
  hostport=${HTTPS_PROXY#*://}; hostport=${hostport%/}; hostport=${hostport##*@}
  proxy=(--proxy=http "--proxy_host=${hostport%:*}" "--proxy_port=${hostport##*:}")
fi

# `yes` dies of SIGPIPE when sdkmanager stops reading; that is not a failure.
(yes || true) | "$sdkmanager" "${proxy[@]}" --licenses >/dev/null
[ -d "$ANDROID_HOME/ndk/$NDK_VERSION" ] && [ -d "$ANDROID_HOME/build-tools/37.0.0" ] \
  && [ -d "$ANDROID_HOME/platforms/android-37.0" ] && [ -d "$ANDROID_HOME/platform-tools" ] \
  || "$sdkmanager" "${proxy[@]}" --install platform-tools "$PLATFORM" "$BUILD_TOOLS" "ndk;$NDK_VERSION" >/dev/null

rustup target add "${RUST_TARGETS[@]}"

echo "Android SDK ready."
echo "export ANDROID_HOME=$ANDROID_HOME"
echo "export NDK_HOME=$ANDROID_HOME/ndk/$NDK_VERSION"
