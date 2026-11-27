#!/usr/bin/env bash
# Deploy the static install page. Idle unless HUNT_AUTHORIZE_DEPLOY=1.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

SOURCE="$REPO_ROOT/distribution/landing"
OUT="$REPO_ROOT/distribution/out/landing"

cat <<EOF
Deploy the static install page to its own Vercel project.
The script stages a copy outside the git repo, then runs:

  npx --yes vercel@latest deploy <staged-dir> --prod --yes --project "\$HUNT_LANDING_PROJECT_NAME" --create-if-missing

The page reads distribution/landing/config.local.js when that file exists.
Blank URLs stay disabled. Run scripts/deployment/render-landing-config.sh
after you have a new install URL, then deploy again to the same project name
so players keep one link.

EOF

require_1 "HUNT_AUTHORIZE_DEPLOY" "Refusing to deploy the install page. Set HUNT_AUTHORIZE_DEPLOY=1 and HUNT_LANDING_PROJECT_NAME."

if [ -z "${HUNT_LANDING_PROJECT_NAME:-}" ]; then
  die "Set HUNT_LANDING_PROJECT_NAME to the Vercel project name you want for the install page."
fi

rm -rf "$OUT"
mkdir -p "$OUT"
cp "$SOURCE/index.html" "$SOURCE/styles.css" "$SOURCE/install.js" "$SOURCE/robots.txt" "$SOURCE/vercel.json" "$OUT/"

if [ -f "$SOURCE/config.local.js" ]; then
  cp "$SOURCE/config.local.js" "$OUT/config.js"
  printf 'Baking config.local.js into the deploy bundle.\n'
else
  cp "$SOURCE/config.js" "$OUT/config.js"
  printf 'No config.local.js. Deploying with every download left unpublished.\n'
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/hunt-landing.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$OUT"/. "$STAGE"/

# Staged outside the repo so a gitignored output directory is still uploaded.
if [ -n "${HUNT_VERCEL_SCOPE:-}" ]; then
  npx --yes vercel@latest deploy "$STAGE" --prod --yes --project "$HUNT_LANDING_PROJECT_NAME" --create-if-missing --scope "$HUNT_VERCEL_SCOPE"
else
  npx --yes vercel@latest deploy "$STAGE" --prod --yes --project "$HUNT_LANDING_PROJECT_NAME" --create-if-missing
fi
