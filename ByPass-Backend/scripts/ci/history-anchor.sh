#!/usr/bin/env bash
# Prints the migration version that deploys check against the remote history
# (scripts/ci/check-history.py): the checked-in *_remote_baseline.sql if there
# is one, otherwise the oldest migration. Production history was reconciled
# with `supabase migration repair`, so every migration from the oldest one up
# is recorded remotely; a missing anchor or any remote-only version still
# fails closed.
set -euo pipefail
dir="${1:-supabase/migrations}"
baselines="$(find "$dir" -maxdepth 1 -type f -name '*_remote_baseline.sql' | sort)"
count="$(printf '%s' "$baselines" | grep -c . || true)"
if [ "$count" -gt 1 ]; then
  echo "::error::More than one *_remote_baseline.sql in $dir" >&2
  exit 1
fi
if [ "$count" -eq 1 ]; then
  file="$baselines"
else
  file="$(find "$dir" -maxdepth 1 -type f -name '*.sql' | sort | head -n 1)"
fi
[ -n "$file" ] || { echo "::error::No migrations found in $dir" >&2; exit 1; }
version="$(basename "$file" .sql)"
version="${version%%_*}"
[[ "$version" =~ ^[0-9]{8,}$ ]] || {
  echo "::error::Migration file $file must start with an 8+ digit version" >&2
  exit 1
}
echo "$version"
