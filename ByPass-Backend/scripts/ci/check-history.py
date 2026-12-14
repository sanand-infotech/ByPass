"""Fail closed when the recorded remote migration history is not represented locally."""

import re
import sys
from pathlib import Path

VERSION = re.compile(r"\d{8,}")


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit("usage: check-history.py <migration-list> <baseline-version>")

    history_path = Path(sys.argv[1])
    baseline_version = sys.argv[2]
    if not VERSION.fullmatch(baseline_version):
        raise SystemExit("Baseline version must contain at least eight digits")

    local_versions: set[str] = set()
    remote_versions: set[str] = set()
    for line in history_path.read_text(encoding="utf-8").splitlines():
        if "|" not in line:
            continue
        columns = [column.strip() for column in line.split("|")]
        if len(columns) < 2:
            continue
        local_version, remote_version = columns[:2]
        if VERSION.fullmatch(local_version):
            local_versions.add(local_version)
        if VERSION.fullmatch(remote_version):
            remote_versions.add(remote_version)

    if not local_versions:
        raise SystemExit(
            "::error::Could not verify local and remote migration history; refusing deployment."
        )

    if baseline_version not in local_versions:
        raise SystemExit(
            f"::error::Baseline version {baseline_version} is not listed as a local migration."
        )
    if baseline_version not in remote_versions:
        raise SystemExit(
            f"::error::Baseline {baseline_version} is not recorded as applied remotely; "
            "refusing to push the baseline schema to production."
        )

    remote_only = sorted(remote_versions - local_versions)
    if remote_only:
        raise SystemExit(
            "::error::Applied remotely but missing from supabase/migrations: "
            + ", ".join(remote_only)
            + ". Reconcile history before deploying."
        )

    print(
        f"History OK: baseline {baseline_version} is applied; "
        f"{len(remote_versions)} remote versions are represented locally."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
