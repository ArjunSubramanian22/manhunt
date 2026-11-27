#!/usr/bin/env bash
# Open Apple device registration. Idle unless HUNT_AUTHORIZE_APPLE=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

cat <<EOF
Ad Hoc registration for the paid Apple Developer team.

$(cmd_device_create)

When the CLI asks how to register devices, choose Website and share the URL it prints.
One URL can be opened on every iPhone. Run it on the phone that will play, in Safari.
Copy that URL into HUNT_DEVICE_REGISTRATION_URL. Do not invent a replacement.

Then list what finished:

$(cmd_device_list)

A phone that appears here is on Expo's list. Apple receives the UDID when the next
internal build or re-sign puts it into a provisioning profile. On a new or recently
renewed membership, Apple can take 24–72 hours to process a newly added device.
The paid program allows 100 iPhones per membership year. Disabling a device does
not free that slot until the membership renews.

EOF

require_1 "HUNT_AUTHORIZE_APPLE" "Refusing to register devices. Set HUNT_AUTHORIZE_APPLE=1 to run the command above. It signs into Apple and adds UDIDs to the Expo device list."

resolve_expo_dir
cd "$EXPO_DIR"
printf 'Running in %s\n' "$EXPO_DIR"
npx --yes eas-cli@latest device:create
printf '\nCurrent devices:\n'
if [ -n "${APPLE_TEAM_ID:-}" ]; then
  npx --yes eas-cli@latest device:list --apple-team-id "$APPLE_TEAM_ID"
else
  npx --yes eas-cli@latest device:list
fi
