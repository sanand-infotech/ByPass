"""Tests for the read-only Supabase deployment proposal."""

import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).with_name("write-supabase-deployment-plan.py")
SPEC = importlib.util.spec_from_file_location("deployment_plan", SCRIPT)
assert SPEC and SPEC.loader
deployment_plan = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(deployment_plan)


class DeploymentPlanTests(unittest.TestCase):
    def test_plan_lists_pending_sql_and_omits_legacy_function(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "supabase/migrations").mkdir(parents=True)
            (root / "supabase/functions/live/index.ts").parent.mkdir(parents=True)
            (root / "supabase/functions/legacy/index.ts").parent.mkdir(parents=True)
            (root / "supabase/config.jsonc").write_text("{}", encoding="utf-8")
            (root / "supabase/migrations/20260101000000_example.sql").write_text(
                "select 1;", encoding="utf-8"
            )
            (root / "supabase/functions/live/index.ts").write_text(
                "export {};", encoding="utf-8"
            )
            (root / "supabase/functions/legacy/index.ts").write_text(
                "export {};", encoding="utf-8"
            )
            with patch.object(deployment_plan, "LEGACY_FUNCTIONS", {"legacy"}):
                manifest, sql = deployment_plan.collect_plan(
                    "Would apply 20260101000000_example.sql",
                    "project-ref",
                    "commit",
                    root,
                )

        self.assertEqual(sql, [("20260101000000_example.sql", "select 1;")])
        self.assertEqual([function["slug"] for function in manifest["functions"]], ["live"])

    def test_untracked_migration_reference_fails_closed(self) -> None:
        with self.assertRaisesRegex(SystemExit, "not found in the repository"):
            deployment_plan.collect_plan(
                "Would apply 20260101000000_missing.sql",
                "project-ref",
                "commit",
            )

    def test_summary_discloses_runtime_secret_name_but_not_value(self) -> None:
        manifest = {
            "config_sha256": "abc123",
            "functions": [{"slug": "one", "verify_jwt": True, "files": []}],
            "shared_files": [],
            "runtime_configs": [],
        }
        summary = deployment_plan.render_summary(manifest, [], "project-ref", "commit")
        self.assertIn(deployment_plan.RUNTIME_SECRET, summary)
        self.assertNotIn("FCM_SERVICE_ACCOUNT_JSON=", summary)


if __name__ == "__main__":
    unittest.main()
