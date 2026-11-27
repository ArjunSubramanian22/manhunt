#!/usr/bin/env bash
# Write distribution/landing/config.local.js from HUNT_* URL variables.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

if ! command -v python3 >/dev/null 2>&1; then
  die "python3 is required to write the install config."
fi

DEST="$REPO_ROOT/distribution/landing/config.local.js"
python3 "$COMMON_DIR/write_landing_config.py" "$DEST"
printf 'Next: HUNT_AUTHORIZE_DEPLOY=1 scripts/deployment/deploy-landing.sh\n'
