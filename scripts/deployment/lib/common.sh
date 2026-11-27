# Shared helpers for HUNT distribution scripts.
# Safe to source under bash 3.2. Does not start builds or network clients.

if [ -n "${HUNT_DEPLOY_COMMON_LOADED:-}" ]; then
  return 0
fi
HUNT_DEPLOY_COMMON_LOADED=1

set -euo pipefail

COMMON_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOYMENT_DIR="$(cd "$COMMON_DIR/.." && pwd)"
REPO_ROOT="$(cd "$DEPLOYMENT_DIR/../.." && pwd)"

die() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

refuse() {
  printf '%s\n' "$1" >&2
  exit 2
}

require_1() {
  local name="$1"
  local message="$2"
  local current=""
  current="$(printenv "$name" 2>/dev/null || true)"
  if [ "$current" != "1" ]; then
    refuse "$message"
  fi
}

resolve_expo_dir() {
  if [ -n "${HUNT_EXPO_DIR:-}" ]; then
    if [ ! -d "$HUNT_EXPO_DIR" ]; then
      die "HUNT_EXPO_DIR is not a directory: $HUNT_EXPO_DIR"
    fi
    EXPO_DIR="$(cd "$HUNT_EXPO_DIR" && pwd)"
  elif [ -f "$REPO_ROOT/app.json" ] || [ -f "$REPO_ROOT/app.config.js" ] || [ -f "$REPO_ROOT/app.config.ts" ]; then
    EXPO_DIR="$REPO_ROOT"
  else
    die "No Expo app config found. Set HUNT_EXPO_DIR to the Expo app root. Looked for app.json, app.config.js, or app.config.ts in $REPO_ROOT."
  fi

  if [ ! -f "$EXPO_DIR/eas.json" ]; then
    die "No eas.json in $EXPO_DIR. Review distribution/proposed/eas.json and copy it to the Expo app root. This script does not copy it."
  fi
  if ! grep -q '"internal"' "$EXPO_DIR/eas.json"; then
    die "eas.json in $EXPO_DIR has no internal distribution profile. Use the preview profile in distribution/proposed/eas.json."
  fi
}

require_local_expo_cli() {
  if [ ! -x "$EXPO_DIR/node_modules/.bin/expo" ]; then
    die "The Expo CLI is not installed in $EXPO_DIR. Install the app dependencies from the Expo app first. This script does not change package.json."
  fi
}

require_build_mode() {
  case "${HUNT_BUILD_MODE:-}" in
    local|cloud) ;;
    *)
      refuse "Set HUNT_BUILD_MODE=local or HUNT_BUILD_MODE=cloud. local writes an archive on this machine. cloud uses one included Expo build and is the path that returns a player install URL."
      ;;
  esac
  if [ "$HUNT_BUILD_MODE" = "cloud" ]; then
    require_1 "HUNT_AUTHORIZE_CLOUD_BUILD" "Refusing the cloud build. Confirm the Expo account is on the Free plan and this build will not be billed, then set HUNT_AUTHORIZE_CLOUD_BUILD=1. A re-sign counts as another iOS build."
  fi
}

ensure_native_out() {
  NATIVE_OUT="$REPO_ROOT/distribution/out/native"
  mkdir -p "$NATIVE_OUT"
}

cmd_device_create() {
  printf '%s\n' "npx --yes eas-cli@latest device:create"
}

cmd_device_list() {
  if [ -n "${APPLE_TEAM_ID:-}" ]; then
    printf '%s\n' "npx --yes eas-cli@latest device:list --apple-team-id $APPLE_TEAM_ID"
  else
    printf '%s\n' "npx --yes eas-cli@latest device:list"
  fi
}

cmd_ios_cloud() {
  printf '%s\n' "npx --yes eas-cli@latest build --platform ios --profile preview --wait --message \"HUNT ad hoc preview\""
}

cmd_ios_local() {
  printf '%s\n' "npx --yes eas-cli@latest build --platform ios --profile preview --local --output \"$REPO_ROOT/distribution/out/native/hunt.ipa\" --message \"HUNT ad hoc preview\""
}

cmd_ios_ci() {
  printf '%s\n' "npx --yes eas-cli@latest build --platform ios --profile preview --non-interactive --refresh-ad-hoc-provisioning-profile --wait --message \"HUNT ad hoc preview\""
}

cmd_android_cloud() {
  printf '%s\n' "npx --yes eas-cli@latest build --platform android --profile preview --wait --message \"HUNT signed APK\""
}

cmd_android_local() {
  printf '%s\n' "npx --yes eas-cli@latest build --platform android --profile preview --local --output \"$REPO_ROOT/distribution/out/native/hunt.apk\" --message \"HUNT signed APK\""
}

cmd_resign() {
  if [ -n "${HUNT_IOS_BUILD_ID:-}" ]; then
    printf '%s\n' "npx --yes eas-cli@latest build:resign --platform ios --target-profile preview --source-profile preview --id $HUNT_IOS_BUILD_ID --wait"
  else
    printf '%s\n' "npx --yes eas-cli@latest build:resign --platform ios --target-profile preview --source-profile preview --wait"
  fi
}

cmd_export_web() {
  printf '%s\n' "npx --yes eas-cli@latest env:exec preview \"npx expo export --platform web --output-dir $REPO_ROOT/distribution/out/web\""
}

cmd_export_web_shell() {
  printf '%s\n' "npx expo export --platform web --output-dir \"$REPO_ROOT/distribution/out/web\""
}

print_cloud_warning() {
  cat <<'EOF'
Cloud build check, before you set HUNT_AUTHORIZE_CLOUD_BUILD=1:
- The Expo account stays on the Free plan.
- You have confirmed on https://expo.dev/pricing that this build is inside the included 15 iOS and 15 Android builds.
- A re-sign counts as another iOS build.
- Large workers are outside the Free plan. Leave the worker size unset.
- The Free plan queue is low priority and can wait more than 90 minutes. Start the one iOS build as early as possible.
- If Expo asks for a payment method, stop.
EOF
}
