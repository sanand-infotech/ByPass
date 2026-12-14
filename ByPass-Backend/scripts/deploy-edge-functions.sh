#!/usr/bin/env bash
set -euo pipefail

PROJECT_REF="${1:?Usage: scripts/deploy-edge-functions.sh <project-ref>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

deployed=0
while IFS= read -r -d '' entrypoint; do
  slug="${entrypoint#supabase/functions/}"
  slug="${slug%/index.ts}"

  case "$slug" in
    get_location_from_address)
      echo "Skipping legacy local alias: $slug"
      continue
      ;;
  esac

  echo "Deploying Edge Function: $slug"
  supabase functions deploy "$slug" --remote="$PROJECT_REF" --use-api --yes
  deployed=$((deployed + 1))
done < <(
  find supabase/functions -mindepth 2 -maxdepth 2 -name index.ts -print0 |
    sort -z
)

if [ "$deployed" -eq 0 ]; then
  echo "No deployable Edge Functions found." >&2
  exit 1
fi

echo "Deployed $deployed Edge Functions."
