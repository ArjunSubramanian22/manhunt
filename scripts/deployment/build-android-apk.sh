#!/usr/bin/env bash
# Signed release APK. Idle unless HUNT_AUTHORIZE_BUILD=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

cat <<EOF
Signed Android APK. Profile: preview. buildType: apk.

Player download URL, one included cloud build:
  $(cmd_android_cloud)

APK on this Mac. Sideload the file, or host the https URL yourself:
  $(cmd_android_local)

The first build with remote credentials asks EAS to generate a keystore.
Accept that keystore and reuse it for every later APK. A second keystore
makes Android refuse to install the new file over the old one.
Download a backup with:
  npx --yes eas-cli@latest credentials --platform android
Store the backup outside this repository.

EOF
print_cloud_warning
printf '\n'

require_1 "HUNT_AUTHORIZE_BUILD" "Refusing to start the Android build. Set HUNT_AUTHORIZE_BUILD=1 and HUNT_BUILD_MODE=local or HUNT_BUILD_MODE=cloud."
require_build_mode
resolve_expo_dir

cd "$EXPO_DIR"
if [ "$HUNT_BUILD_MODE" = "local" ]; then
  ensure_native_out
  printf 'Running local Android build. Output: %s/hunt.apk\n' "$NATIVE_OUT"
  exec npx --yes eas-cli@latest build \
    --platform android \
    --profile preview \
    --local \
    --output "$NATIVE_OUT/hunt.apk" \
    --message "HUNT signed APK"
fi

printf 'Running cloud Android build. Copy the https APK or build-page URL into HUNT_ANDROID_INSTALL_URL.\n'
exec npx --yes eas-cli@latest build \
  --platform android \
  --profile preview \
  --wait \
  --message "HUNT signed APK"
