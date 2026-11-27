#!/usr/bin/env bash
# Standalone Ad Hoc iOS build. Idle unless HUNT_AUTHORIZE_BUILD=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

cat <<EOF
iOS standalone Ad Hoc build. Profile: preview.

Player install URL, one included cloud build:
  $(cmd_ios_cloud)

Archive on this Mac. iPhones cannot install the IPA from a file share.
Use this when you already have an https host for the manifest in
distribution/proposed/ios-ota-manifest.plist:
  $(cmd_ios_local)

Unattended retry, EAS CLI 19.1.0 or newer, after the Apple login is stored:
  $(cmd_ios_ci)

EOF
print_cloud_warning
printf '\n'

require_1 "HUNT_AUTHORIZE_BUILD" "Refusing to start the iOS build. Set HUNT_AUTHORIZE_BUILD=1 and HUNT_BUILD_MODE=local or HUNT_BUILD_MODE=cloud."
require_build_mode
resolve_expo_dir

cd "$EXPO_DIR"
if [ "$HUNT_BUILD_MODE" = "local" ]; then
  ensure_native_out
  printf 'Running local iOS build. Output: %s/hunt.ipa\n' "$NATIVE_OUT"
  exec npx --yes eas-cli@latest build \
    --platform ios \
    --profile preview \
    --local \
    --output "$NATIVE_OUT/hunt.ipa" \
    --message "HUNT ad hoc preview"
fi

printf 'Running cloud iOS build. Copy the install page URL from the output into HUNT_IOS_INSTALL_URL.\n'
printf 'A URL that ends in .ipa is the archive. The iPhone button needs the install page URL.\n'
exec npx --yes eas-cli@latest build \
  --platform ios \
  --profile preview \
  --wait \
  --message "HUNT ad hoc preview"
