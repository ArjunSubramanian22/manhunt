#!/usr/bin/env bash
# Print the exact distribution commands. Does not run them.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

cat <<EOF
Run these from the Expo app root after distribution/proposed/eas.json has been merged
and the placeholder bundle ids have been replaced. None of these commands are started
by printing them.

One-time account setup
  npx --yes eas-cli@latest login
  npx --yes eas-cli@latest whoami
  npx --yes eas-cli@latest init
  npx --yes vercel@latest login
  npx --yes vercel@latest whoami

Register iPhones for Ad Hoc
  $(cmd_device_create)
  $(cmd_device_list)

Standalone iOS Ad Hoc build, Expo-hosted install URL
  $(cmd_ios_cloud)

Standalone iOS archive on this Mac, no player install URL by itself
  $(cmd_ios_local)

Unattended iOS retry after devices are already on the Apple team
  $(cmd_ios_ci)

Signed Android APK, Expo-hosted download URL
  $(cmd_android_cloud)

Signed Android APK on this Mac
  $(cmd_android_local)

Re-sign the existing iOS archive after a late registration
  $(cmd_resign)

List finished preview builds and copy the install URL from the output
  npx --yes eas-cli@latest build:list --platform ios --build-profile preview --distribution internal --status finished --limit 5
  npx --yes eas-cli@latest build:list --platform android --build-profile preview --distribution internal --status finished --limit 5

Preview environment values used by the cloud build and the web export
  npx --yes eas-cli@latest env:list preview
  npx --yes eas-cli@latest env:set preview --name EXPO_PUBLIC_SUPABASE_URL --value <VALUE> --visibility sensitive
  npx --yes eas-cli@latest env:set preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <VALUE> --visibility sensitive
  npx --yes eas-cli@latest env:set preview --name EXPO_PUBLIC_APP_URL --value <VALUE> --visibility plaintext
  npx --yes eas-cli@latest env:set preview --name EAS_PROJECT_ID --value <VALUE> --visibility plaintext

Web export, then deploy the static bundle
  $(cmd_export_web)
  HUNT_AUTHORIZE_DEPLOY=1 HUNT_WEB_PROJECT_NAME="<vercel project name>" "$REPO_ROOT/scripts/deployment/deploy-web.sh"
  # deploy-web.sh stages the export outside the git repo, then runs:
  # npx --yes vercel@latest deploy <staged-dir> --prod --yes --project "\$HUNT_WEB_PROJECT_NAME" --create-if-missing

Install page
  HUNT_IOS_INSTALL_URL="<url printed by the iOS build>" \\
  HUNT_ANDROID_INSTALL_URL="<url printed by the Android build>" \\
  HUNT_WEB_PLAY_URL="<url printed by the web deploy>" \\
  HUNT_DEVICE_REGISTRATION_URL="<url printed by eas device:create>" \\
  "$REPO_ROOT/scripts/deployment/render-landing-config.sh"
  HUNT_AUTHORIZE_DEPLOY=1 HUNT_LANDING_PROJECT_NAME="<vercel project name>" \\
  "$REPO_ROOT/scripts/deployment/deploy-landing.sh"

The build, device, and deploy scripts stay idle until the matching
HUNT_AUTHORIZE_* variable is 1. See docs/DEPLOYMENT.md.
EOF
