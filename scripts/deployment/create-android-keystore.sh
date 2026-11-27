#!/usr/bin/env bash
# Optional local Android keystore. Idle unless HUNT_AUTHORIZE_KEYSTORE=1.
# The primary path is the EAS-managed keystore from the first APK build.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

DEST="${HOME}/.hunt/hunt-upload.keystore"

cat <<EOF
Optional local upload keystore. Prefer the EAS-managed keystore so every APK
uses the same key without a password stored in the repository.

  keytool -genkeypair -v \\
    -storetype PKCS12 \\
    -keystore "$DEST" \\
    -alias hunt \\
    -keyalg RSA \\
    -keysize 2048 \\
    -validity 10000 \\
    -dname "CN=HUNT"

keytool prompts for the passwords. They are not written into this repository.
If you use this file, point credentials.json at it from outside the repo and
set credentialsSource to local on the preview profile.

EOF

require_1 "HUNT_AUTHORIZE_KEYSTORE" "Refusing to create a keystore. Set HUNT_AUTHORIZE_KEYSTORE=1 to run keytool into $DEST."

if ! command -v keytool >/dev/null 2>&1; then
  die "keytool is not on PATH. Install a JDK, or use the EAS-managed keystore instead."
fi

case "$DEST" in
  "$REPO_ROOT"|"$REPO_ROOT"/*)
    die "Refusing to write a keystore inside the repository."
    ;;
esac

if [ -e "$DEST" ]; then
  die "Refusing to overwrite $DEST."
fi

mkdir -p "${HOME}/.hunt"
chmod 700 "${HOME}/.hunt"
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$DEST" \
  -alias hunt \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -dname "CN=HUNT"
chmod 600 "$DEST"
printf 'Wrote %s\n' "$DEST"
printf 'Alias: hunt. Store the passwords outside the repository.\n'
