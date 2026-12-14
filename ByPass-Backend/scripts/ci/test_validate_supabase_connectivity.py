import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

from validate_supabase_connectivity import (
    CLI_VERSION,
    Validation,
    find_records,
    function_rows,
    parse_json_output,
    redact,
)


class SupabaseConnectivityHelpersTests(unittest.TestCase):
    def test_redacts_credentials_from_command_output(self) -> None:
        message = "token=abc password=secret"
        self.assertEqual(
            redact(message, ["abc", "secret"]),
            "token=[REDACTED] password=[REDACTED]",
        )

    def test_redacts_passwords_embedded_in_connection_urls(self) -> None:
        self.assertEqual(
            redact("postgres://admin:secret@db.example.test/postgres", []),
            "postgres://admin:[REDACTED]@db.example.test/postgres",
        )

    def test_parses_function_collection_and_statuses(self) -> None:
        payload = parse_json_output(
            '{"functions":[{"slug":"alerts","status":"ACTIVE"}]}'
        )
        functions = find_records(payload, "functions")
        self.assertEqual(function_rows(functions), "alerts: ACTIVE")

    def test_invalid_cli_json_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            parse_json_output("not json")

    def run_validation(self, *, pooler_url: str = ""):
        project_ref = "a" * 20
        access_token = "test-access-token-value"
        database_password = "test-database-password"
        calls = []

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            summary_path = root / "summary.md"
            output_path = root / "outputs.txt"
            environment = {
                "CLI_SETUP_OUTCOME": "success",
                "SUPABASE_ACCESS_TOKEN": access_token,
                "SUPABASE_PROJECT_ID": project_ref,
                "SUPABASE_DB_PASSWORD": database_password,
                "SUPABASE_DB_POOLER_URL": pooler_url,
                "GITHUB_STEP_SUMMARY": str(summary_path),
                "GITHUB_OUTPUT": str(output_path),
                "RUNNER_TEMP": directory,
            }

            def fake_run(arguments, **_kwargs):
                calls.append(arguments[1:])
                stdout = ""
                if arguments[1:] == ["--version"]:
                    stdout = CLI_VERSION
                elif arguments[1:3] == ["db", "dump"]:
                    dump_file = Path(arguments[arguments.index("--file") + 1])
                    dump_file.write_text("CREATE TABLE public.fixture (id integer);\n")
                elif arguments[1:3] == ["db", "query"]:
                    stdout = json.dumps({
                        "rows": [{
                            "database": "postgres",
                            "connected_role": "postgres",
                            "postgres_version": "17.6",
                            "current_schema": "public",
                        }],
                    })
                elif arguments[1:3] == ["functions", "list"]:
                    stdout = json.dumps({
                        "functions": [{"slug": "fixture-function", "status": "ACTIVE"}],
                    })
                else:
                    raise AssertionError(f"Unexpected command: {arguments[1:]}")
                return CompletedProcess(arguments, 0, stdout, "")

            with patch.dict(os.environ, environment, clear=True), \
                    patch("validate_supabase_connectivity.shutil.which", return_value="/usr/bin/supabase"), \
                    patch("validate_supabase_connectivity.subprocess.run", side_effect=fake_run), \
                    contextlib.redirect_stdout(io.StringIO()):
                failures = Validation().run()

            report = summary_path.read_text(encoding="utf-8")
            output = output_path.read_text(encoding="utf-8")
            return failures, report, output, calls, access_token, database_password, project_ref

    def test_validation_runs_independent_checks_without_logging_secrets(self) -> None:
        failures, report, output, calls, access_token, database_password, project_ref = (
            self.run_validation()
        )
        self.assertEqual(failures, 0)
        self.assertIn("fixture-function: ACTIVE", report)
        self.assertIn("edge_functions_read", report)
        self.assertIn("does not require projects_read", report)
        self.assertNotIn("projects list", report)
        self.assertNotIn(access_token, report)
        self.assertNotIn(database_password, report)
        self.assertNotIn(project_ref, report)
        self.assertIn("critical_failures=0", output)
        self.assertIn("database-password authentication too", report)
        self.assertEqual(len(calls), 3)

    def test_pooler_url_is_used_for_schema_check_without_logging_it(self) -> None:
        pooler_url = (
            "postgresql://test-user:test-database-password@pooler.example.test:6543/postgres"
        )
        failures, report, _output, calls, *_secrets = self.run_validation(
            pooler_url=pooler_url
        )
        self.assertEqual(failures, 0)
        dump_call = next(call for call in calls if call[:2] == ["db", "dump"])
        self.assertIn(f"--remote={pooler_url}", dump_call)
        self.assertNotIn("--password", dump_call)
        self.assertNotIn(pooler_url, report)

    def test_pooler_password_must_match_configured_database_password(self) -> None:
        pooler_url = (
            "postgresql://test-user:other-password@pooler.example.test:6543/postgres"
        )
        failures, report, _output, calls, *_secrets = self.run_validation(
            pooler_url=pooler_url
        )
        self.assertGreater(failures, 0)
        self.assertIn("does not match SUPABASE_DB_PASSWORD", report)
        self.assertNotIn(pooler_url, report)
        self.assertFalse(any(call[:2] == ["db", "dump"] for call in calls))

    def test_authentication_and_project_access_use_target_scoped_reads(self) -> None:
        failures, report, output, calls, *_secrets = self.run_validation()
        self.assertEqual(failures, 0)
        self.assertIn("fixture-function: ACTIVE", report)
        self.assertIn("Supabase Authentication: **PASS**", report)
        self.assertIn("Project Access: **PASS**", report)
        self.assertIn("critical_failures=", output)
        self.assertEqual(len(calls), 3)


if __name__ == "__main__":
    unittest.main()
