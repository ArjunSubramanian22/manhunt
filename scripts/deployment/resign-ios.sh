#!/usr/bin/env bash
# Re-sign an existing iOS archive onto newly registered devices.
# Idle unless HUNT_AUTHORIZE_BUILD=1 and HUNT_AUTHORIZE_CLOUD_BUILD=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

cat <<EOF
Re-sign the existing iOS archive so newly registered phones can install it.
This starts another Expo iOS build and reuses the compiled app. It does not
rebuild the JavaScript bundle.

$(cmd_resign)

The command prints a new install URL. The previous iPhone link stays limited
to the old device list. Put the new URL in HUNT_IOS_INSTALL_URL and redeploy
the landing page.

Wait until the late phones show in eas device:list. If the re-sign fails
immediately after a new registration, Apple is still processing the UDID.
Run the same command again after that finishes. On a new or recently renewed
membership the wait can be 24–72 hours.

A local IPA from HUNT_BUILD_MODE=local is not an Expo-hosted archive. Re-sign
applies to a build eas already has. For a local-only IPA, run a new local
iOS build after the device is registered, then update the manifest URL.

EOF
print_cloud_warning
printf '\n'

require_1 "HUNT_AUTHORIZE_BUILD" "Refusing to re-sign. Set HUNT_AUTHORIZE_BUILD=1 and HUNT_AUTHORIZE_CLOUD_BUILD=1."
require_1 "HUNT_AUTHORIZE_CLOUD_BUILD" "Refusing to re-sign. A re-sign uses one included iOS build. Set HUNT_AUTHORIZE_CLOUD_BUILD=1 after you confirm it will not be billed."
resolve_expo_dir

cd "$EXPO_DIR"
if [ -n "${HUNT_IOS_BUILD_ID:-}" ]; then
  exec npx --yes eas-cli@latest build:resign \
    --platform ios \
    --target-profile preview \
    --source-profile preview \
    --id "$HUNT_IOS_BUILD_ID" \
    --wait
fi

exec npx --yes eas-cli@latest build:resign \
  --platform ios \
  --target-profile preview \
  --source-profile preview \
  --wait
