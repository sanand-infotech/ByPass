#!/usr/bin/env bash
# Reverse-engineers the live Supabase project into this repo. READ-ONLY on the remote,
# except `--baseline`, which only writes rows to the remote migration-history table
# (supabase_migrations.schema_migrations) after you confirm. It never changes schema or data.
#
# Needs (environment variables, never arguments, so they stay out of shell history):
#   SUPABASE_ACCESS_TOKEN   personal access token (Dashboard → Account → Access Tokens)
#   SUPABASE_DB_PASSWORD    database password (Dashboard → Project Settings → Database)
#
# Usage:
#   scripts/pull-remote.sh <project-ref>              # discovery only
#   scripts/pull-remote.sh <project-ref> --baseline   # + create the baseline migration
#
# Output:
#   discovery/            function list, secret NAMES, auth config (secrets removed),
#                         migration history, inspect reports, function source diff
#   database/remote/      schema dumps (public + other app schemas, storage, roles)
#   supabase/functions/   functions that exist remotely but not in the repo (existing
#                         local functions are never overwritten; differences go to
#                         discovery/functions.diff.txt)
set -euo pipefail

REF="${1:-}"
MODE="${2:-}"
if [[ -z "$REF" ]]; then
  echo "usage: $0 <project-ref> [--baseline]" >&2
  exit 64
fi
: "${SUPABASE_ACCESS_TOKEN:?export SUPABASE_ACCESS_TOKEN first}"
: "${SUPABASE_DB_PASSWORD:?export SUPABASE_DB_PASSWORD first}"
command -v supabase >/dev/null || { echo "Install the Supabase CLI: brew install supabase/tap/supabase" >&2; exit 69; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
DISC="$ROOT/discovery"
REMOTE="$ROOT/database/remote"
mkdir -p "$DISC" "$REMOTE"
warn() { echo "WARN: $*" >&2; }
step() { echo; echo "==> $*"; }

# Every command names the project explicitly (--remote=<ref>), so nothing depends on a
# previously linked project. Written for Supabase CLI 3.x.
R=(--remote="$REF")
DBR=(--remote="$REF" --password "$SUPABASE_DB_PASSWORD")
# Pulls JSON rows out of CLI output whatever its envelope (a bare list, or {"data": [...]}).
rows='import json,sys
d=json.load(sys.stdin)
if isinstance(d,dict):
    d=next((v for v in d.values() if isinstance(v,list)),[])
print(json.dumps(d))'

step "Edge Functions"
supabase functions list "${R[@]}" --output-format json | python3 -c "$rows" > "$DISC/functions.remote.json"
SLUGS=$(python3 -c 'import json,sys; print("\n".join((f.get("slug") or f.get("name")) for f in json.load(open(sys.argv[1]))))' "$DISC/functions.remote.json")
echo "$SLUGS" | sed 's/^/  - /'

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/supabase/functions"
: > "$DISC/functions.diff.txt"
for slug in $SLUGS; do
  if ! (cd "$TMP" && supabase functions download "$slug" "${R[@]}" --use-api >/dev/null 2>&1); then
    warn "could not download $slug (it may have been deployed in a format the CLI cannot unpack)"
    continue
  fi
  if [[ -d "supabase/functions/$slug" ]]; then
    diff -ru "supabase/functions/$slug" "$TMP/supabase/functions/$slug" >> "$DISC/functions.diff.txt" || true
  else
    cp -R "$TMP/supabase/functions/$slug" "supabase/functions/$slug"
    echo "  + recovered $slug (was not in the repo)"
  fi
done
echo "  source differences: discovery/functions.diff.txt ($(wc -l < "$DISC/functions.diff.txt") lines; empty = repo matches production)"

step "Function secrets (names only; values are never readable)"
supabase secrets list "${R[@]}" --output-format json | python3 -c "$rows" \
  | python3 -c 'import json,sys; print("\n".join(sorted(s["name"] for s in json.load(sys.stdin))))' \
  > "$DISC/function_secret_names.txt"
cat "$DISC/function_secret_names.txt" | sed 's/^/  - /'

step "Auth configuration (secret fields removed)"
curl -sf "https://api.supabase.com/v1/projects/$REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  | python3 -c '
import json, re, sys
cfg = json.load(sys.stdin)
secret = re.compile(r"(secret|password|pass|token|key|sid|private)", re.I)
clean = {k: ("<redacted>" if secret.search(k) and v not in (None, "", False) else v) for k, v in sorted(cfg.items())}
json.dump(clean, sys.stdout, indent=2)
' > "$DISC/auth_config.json" || warn "auth config not readable with this token"

step "Project config vs. supabase/config.jsonc (auth, API, storage settings)"
supabase config diff "${R[@]}" > "$DISC/config_diff.txt" 2>&1 || true
echo "  wrote discovery/config_diff.txt (git-ignored: review it before sharing)"

step "Database schema dumps"
supabase db dump "${DBR[@]}" -f "$REMOTE/schema.sql"
supabase db dump "${DBR[@]}" --role-only -f "$REMOTE/roles.sql" || warn "roles dump failed"
supabase db dump "${DBR[@]}" --schema storage -f "$REMOTE/storage_schema.sql" || warn "storage schema dump failed"
supabase db dump "${DBR[@]}" --data-only --schema storage --exclude storage.objects,storage.s3_multipart_uploads,storage.s3_multipart_uploads_parts,storage.migrations \
  -f "$REMOTE/storage_buckets_data.sql" || warn "bucket list dump failed"
echo "  wrote database/remote/*.sql"

step "Migration history"
supabase migration list "${DBR[@]}" | tee "$DISC/migration_list.txt"

step "Database inspection reports"
for report in table-sizes index-usage unused-indexes role-configs db-stats; do
  supabase inspect db "$report" "${DBR[@]}" > "$DISC/inspect_$report.txt" 2>/dev/null || warn "inspect $report failed"
done

if [[ "$MODE" == "--baseline" ]]; then
  BASE=20240101000000
  FILE="supabase/migrations/${BASE}_remote_baseline.sql"
  step "Baseline migration"
  if [[ -f "$FILE" ]]; then
    echo "  $FILE already exists, leaving it alone."
  else
    { echo "-- Baseline: the production schema as dumped by scripts/pull-remote.sh on $(date -u +%F)."
      echo "-- It is marked as already applied in production, so 'db push' never runs it there."
      echo "-- It exists so a fresh local or staging database can be built from scratch."
      echo; cat "$REMOTE/schema.sql"; } > "$FILE"
    echo "  wrote $FILE"
  fi
  OLDER=$(ls supabase/migrations | sed -nE 's/^([0-9]+)_.*\.sql$/\1/p' | awk -v b="$BASE" '$1 <= b')
  echo "  These versions will be RECORDED as applied in production (no SQL is run):"
  echo "$OLDER" | sed 's/^/    /'
  read -r -p "  Type 'record' to continue: " answer
  if [[ "$answer" == "record" ]]; then
    for v in $OLDER; do SUPABASE_YES=1 supabase migration repair --status applied "$v" "${DBR[@]}"; done
    supabase migration list "${DBR[@]}" | tee "$DISC/migration_list.txt"
  else
    echo "  Skipped. Nothing was written to production."
  fi
fi

echo
echo "Done. Review discovery/ and database/remote/, then update docs/02-database-schema.md and"
echo "the verify_jwt values in supabase/config.jsonc from discovery/functions.remote.json."
