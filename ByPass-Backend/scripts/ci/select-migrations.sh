#!/usr/bin/env bash
# Keeps only the migrations up to and including TARGET in the CI workspace, so `supabase db push`
# applies exactly those (in order) and nothing newer. "latest" keeps everything.
# Only the runner's checkout is changed; the repository is not.
set -euo pipefail
TARGET="${1:?usage: select-migrations.sh <version_name|latest>}"
DIR="supabase/migrations"
if [[ "$TARGET" != latest ]]; then
  [[ -f "$DIR/$TARGET.sql" ]] || { echo "::error::$DIR/$TARGET.sql does not exist"; exit 1; }
  cutoff="${TARGET%%_*}"
  for f in "$DIR"/*.sql; do
    v="$(basename "$f")"; v="${v%%_*}"
    if [[ "$v" > "$cutoff" ]]; then echo "  excluded (newer than target): $(basename "$f")"; rm "$f"; fi
  done
fi
# Each version must be unique and follow <digits>_<name>.sql.
bad=$(ls "$DIR" | grep -vE '^[0-9]{8,}_[a-z0-9_]+\.sql$' || true)
[[ -z "$bad" ]] || { echo "::error::Bad migration file names (use: supabase migration new <snake_case_name>):"; echo "$bad"; exit 1; }
dups=$(ls "$DIR" | cut -d_ -f1 | sort | uniq -d)
[[ -z "$dups" ]] || { echo "::error::Duplicate migration versions: $dups"; exit 1; }
echo "Selected migrations:"; ls "$DIR" | sed 's/^/  /'
