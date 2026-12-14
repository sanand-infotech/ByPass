#!/usr/bin/env bash
# Assembles the throwaway E2E database for tests/e2e/supabase from files already in this repo:
#   1. database/remote/urbroute-public-schema.sql  production public schema (schema only, no rows)
#   2. tests/e2e/fixtures/*.sql                     objects that are live but not yet captured in (1)
#   3. supabase/migrations/*.sql                    pending backend migrations, in version order
# The result goes to tests/e2e/supabase/migrations (git-ignored). It only ever feeds the LOCAL e2e stack:
# nothing here talks to a remote project.
set -euo pipefail

E2E_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKEND_DIR="$(cd "$E2E_DIR/../.." && pwd)"
OUT="$E2E_DIR/supabase/migrations"

rm -rf "$OUT"
mkdir -p "$OUT"

cp "$BACKEND_DIR/database/remote/urbroute-public-schema.sql" "$OUT/00000000000000_remote_public_schema.sql"

n=1
for fixture in "$E2E_DIR"/fixtures/*.sql; do
  [ -e "$fixture" ] || continue
  printf -v version '%014d' "$n"
  cp "$fixture" "$OUT/${version}_$(basename "$fixture")"
  n=$((n + 1))
done

for migration in "$BACKEND_DIR"/supabase/migrations/*.sql; do
  [ -e "$migration" ] || continue
  cp "$migration" "$OUT/"
done

echo "E2E migrations assembled in $OUT:"
ls -1 "$OUT"
