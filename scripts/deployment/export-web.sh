#!/usr/bin/env bash
# Export the Expo web bundle into distribution/out/web. Does not deploy.

set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

OUT="$REPO_ROOT/distribution/out/web"
VERCEL_JSON="$REPO_ROOT/distribution/proposed/vercel.web.json"

resolve_expo_dir
require_local_expo_cli
if ! command -v python3 >/dev/null 2>&1; then
  die "python3 is required to prepare the Vercel config for the exported site."
fi

printf 'Exporting the browser fallback to %s\n' "$OUT"
printf 'web.output should be "single" so this folder is a static SPA.\n'

rm -rf "$OUT"
mkdir -p "$OUT"

if [ "${HUNT_WEB_EXPORT_FROM:-eas}" = "shell" ]; then
  printf 'Using the current shell environment. EXPO_PUBLIC_ values must already be exported.\n'
  (cd "$EXPO_DIR" && npx expo export --platform web --output-dir "$OUT")
else
  printf 'Using the EAS preview environment via env:exec.\n'
  (cd "$EXPO_DIR" && npx --yes eas-cli@latest env:exec preview "npx expo export --platform web --output-dir $(printf '%q' "$OUT")")
fi

if [ ! -f "$OUT/index.html" ]; then
  die "Export finished without $OUT/index.html. If web.output is server, this static deploy is the wrong path."
fi

python3 - "$VERCEL_JSON" "$OUT/vercel.json" <<'PY'
import json
import sys

source, output = sys.argv[1], sys.argv[2]
with open(source, encoding="utf-8") as handle:
    config = json.load(handle)
if not isinstance(config, dict):
    raise SystemExit("The proposed Vercel config must be a JSON object.")
config.pop("buildCommand", None)
config.pop("outputDirectory", None)
config.pop("$schema", None)
rewrites = config.get("rewrites")
if not isinstance(rewrites, list):
    rewrites = []
spa = {"source": "/:path*", "destination": "/index.html"}
if not any(
    isinstance(item, dict)
    and item.get("source") == spa["source"]
    and item.get("destination") == spa["destination"]
    for item in rewrites
):
    rewrites.append(spa)
config["rewrites"] = rewrites
config.setdefault("framework", None)
with open(output, "w", encoding="utf-8") as handle:
    json.dump(config, handle, indent=2)
    handle.write("\n")
PY

python3 "$DEPLOYMENT_DIR/verify-spa-config.py" "$OUT/vercel.json"

printf 'Exported %s\n' "$OUT"
printf 'Deploy with scripts/deployment/deploy-web.sh after HUNT_AUTHORIZE_DEPLOY=1.\n'
printf 'The production URL that command prints is HUNT_WEB_PLAY_URL.\n'
