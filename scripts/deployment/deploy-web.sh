#!/usr/bin/env bash
# Deploy distribution/out/web to Vercel. Idle unless HUNT_AUTHORIZE_DEPLOY=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

OUT="$REPO_ROOT/distribution/out/web"

cat <<EOF
Deploy the exported browser app to the Vercel Hobby plan.
The script stages a copy outside the git repo, then runs:

  npx --yes vercel@latest deploy <staged-dir> --prod --yes --project "\$HUNT_WEB_PROJECT_NAME" --create-if-missing

--prod assigns the stable project URL. It does not submit anything to an app store.
Copy the https URL from the output into HUNT_WEB_PLAY_URL.

EOF

require_1 "HUNT_AUTHORIZE_DEPLOY" "Refusing to deploy. Set HUNT_AUTHORIZE_DEPLOY=1 and HUNT_WEB_PROJECT_NAME to a project name on your Vercel account."

if [ -z "${HUNT_WEB_PROJECT_NAME:-}" ]; then
  die "Set HUNT_WEB_PROJECT_NAME to the Vercel project name you want for the browser app."
fi
if [ ! -f "$OUT/index.html" ]; then
  die "No export at $OUT. Run scripts/deployment/export-web.sh first."
fi
if ! python3 "$DEPLOYMENT_DIR/verify-spa-config.py" "$OUT/vercel.json"; then
  die "Run scripts/deployment/export-web.sh so the exported site includes the SPA rewrite."
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/hunt-web.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$OUT"/. "$STAGE"/

# Staged outside the repo so a gitignored export is still uploaded.
if [ -n "${HUNT_VERCEL_SCOPE:-}" ]; then
  npx --yes vercel@latest deploy "$STAGE" --prod --yes --project "$HUNT_WEB_PROJECT_NAME" --create-if-missing --scope "$HUNT_VERCEL_SCOPE"
else
  npx --yes vercel@latest deploy "$STAGE" --prod --yes --project "$HUNT_WEB_PROJECT_NAME" --create-if-missing
fi
