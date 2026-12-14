import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("check-history.py")
BASELINE = "20240101000000"


class CheckHistoryTests(unittest.TestCase):
    def run_check(self, contents: str) -> subprocess.CompletedProcess[str]:
        with tempfile.TemporaryDirectory() as directory:
            history = Path(directory) / "migration-list.txt"
            history.write_text(contents, encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(SCRIPT), str(history), BASELINE],
                capture_output=True,
                check=False,
                text=True,
            )

    def test_allows_pending_local_migrations_after_applied_baseline(self) -> None:
        result = self.run_check(
            "Local | Remote | Time\n"
            f"{BASELINE} | {BASELINE} | 2024-01-01\n"
            "20261130 | | \n"
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_rejects_unapplied_baseline(self) -> None:
        result = self.run_check(f"Local | Remote | Time\n{BASELINE} | | \n")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not recorded as applied remotely", result.stderr)

    def test_rejects_remote_only_migrations(self) -> None:
        result = self.run_check(
            "Local | Remote | Time\n"
            f"{BASELINE} | {BASELINE} | 2024-01-01\n"
            f"| 20250101000000 | 2025-01-01\n"
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("missing from supabase/migrations", result.stderr)

    def test_rejects_unparseable_history(self) -> None:
        result = self.run_check("No migration data found\n")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Could not verify", result.stderr)


if __name__ == "__main__":
    unittest.main()
