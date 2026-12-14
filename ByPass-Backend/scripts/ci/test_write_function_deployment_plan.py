"""Tests for the read-only Edge Function deployment proposal."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("write-function-deployment-plan.py")
SPEC = importlib.util.spec_from_file_location("function_deployment_plan", SCRIPT)
assert SPEC and SPEC.loader
function_plan = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(function_plan)


class FunctionDeploymentPlanTests(unittest.TestCase):
    def test_reads_live_function_details(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            live_path = Path(temporary) / "live.json"
            live_path.write_text(
                json.dumps(
                    [
                        {
                            "slug": "example",
                            "version": 4,
                            "status": "ACTIVE",
                            "verify_jwt": True,
                        }
                    ]
                ),
                encoding="utf-8",
            )
            result = function_plan.read_live_function(live_path, "example")

        self.assertEqual(result["version"], 4)
        self.assertTrue(result["verify_jwt"])

    def test_source_digest_changes_with_file_contents(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "index.ts"
            source.write_text("export const value = 1;", encoding="utf-8")
            first, _ = function_plan.digest_files([source], root)
            source.write_text("export const value = 2;", encoding="utf-8")
            second, _ = function_plan.digest_files([source], root)

        self.assertNotEqual(first, second)


if __name__ == "__main__":
    unittest.main()
