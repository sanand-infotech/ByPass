#!/usr/bin/env bash
# Assembles the SQL that sets up an EMPTY ByPass Supabase project, in order, into ./out (git-ignored):
#   1. database/remote/base-public-schema.sql   base public schema (schema only, no rows)
#   2. tests/e2e/fixtures/*.sql                      objects that were applied by hand in the original
#                                                    project (driver_documents tables + 2 storage buckets,
#                                                    storage policies, the driver review guard trigger)
#   3. supabase/migrations/*.sql                     every backend migration, in version order
# No seed or test data is included. Nothing here connects to a database: apply.sh does that.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$(cd "$HERE/../../.." && pwd)"
OUT="$HERE/out"

rm -rf "$OUT"
mkdir -p "$OUT"

cp "$BACKEND/database/remote/base-public-schema.sql" "$OUT/00000000000000_base_public_schema.sql"
n=1
for fixture in "$BACKEND"/tests/e2e/fixtures/*.sql; do
  printf -v version '%014d' "$n"
  cp "$fixture" "$OUT/${version}_$(basename "$fixture")"
  n=$((n + 1))
done
cp "$BACKEND"/supabase/migrations/*.sql "$OUT/"

echo "Bootstrap SQL assembled in $OUT:"
ls -1 "$OUT"
