#!/usr/bin/env bash
# Creates the release keystore outside the repository, once. Never prints the password.
# Lose this folder and existing installs can no longer be updated. Back it up.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
dir="${NSI_KEYS_DIR:-$(dirname "$root")/never-saw-it-keys}"

if [ -e "$dir/release.keystore" ] || [ -e "$dir/keystore.properties" ]; then
  echo "Keys already exist in $dir, leaving them alone."; exit 0
fi
umask 077
mkdir -p "$dir"
NSI_PW=$(openssl rand -hex 24); export NSI_PW
keytool -genkeypair -keystore "$dir/release.keystore" -storetype PKCS12 -alias neversawit \
  -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Never Saw It, OU=alchemist4real studio, O=alchemist4real studio" \
  -storepass:env NSI_PW -keypass:env NSI_PW >/dev/null 2>&1
cat > "$dir/keystore.properties" <<PROPS
storeFile=release.keystore
storePassword=$NSI_PW
keyAlias=neversawit
keyPassword=$NSI_PW
PROPS
echo "Keys written to $dir. Back that folder up."
