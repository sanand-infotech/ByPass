#!/usr/bin/env python3
"""Run independent, read-only Supabase connectivity checks and write a safe report."""

from __future__ import annotations

import html
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

CLI_VERSION = "3.5.0"
PROJECT_REF_PATTERN = re.compile(r"[a-z0-9]{20}")
QUERY = (
    "SELECT current_database() AS database_name, current_user AS connected_role, "
    "current_setting('server_version') AS postgres_version, "
    "current_schema() AS current_schema;"
)

TROUBLESHOOTING = {
    "GitHub Secrets": (
        "Check repository Actions secrets for the exact, case-sensitive names. "
        "Confirm workflow_dispatch is enabled for this repository."
    ),
    "Supabase CLI": (
        "Review the setup-cli action output and confirm the pinned CLI version is available."
    ),
    "Supabase Authentication": (
        "Check that SUPABASE_ACCESS_TOKEN is valid, unexpired, and available to this workflow. "
        "Authentication is verified with project-scoped read operations; projects_read is not required."
    ),
    "Project Access": (
        "SUPABASE_PROJECT_ID must be the 20-character project ref, not the dashboard name or URL. "
        "Confirm the token's account can access that project."
    ),
    "Database Connection": (
        "Confirm SUPABASE_DB_PASSWORD is current and the project's database is reachable. "
        "If the runner reports IPv6 is unsupported, add SUPABASE_DB_POOLER_URL from the Supabase "
        "Connect dialog and rerun; the pooler URL is used only for this read-only schema dump."
    ),
    "Database Read Query": (
        "Confirm the token has database_read, the project ref is correct, and the remote database "
        "is available. The query is executed with --read-only."
    ),
    "Edge Functions Access": (
        "Confirm the token has edge_functions_read and access to the selected project."
    ),
    "Edge Functions Listing": (
        "Review the sanitized CLI response, verify the project ref, and confirm the token has "
        "edge_functions_read."
    ),
    "Required Permissions": (
        "Successful target-scoped read checks prove database_read and edge_functions_read. "
        "Write permissions cannot be proven without attempting a remote mutation."
    ),
}


def redact(text: str, secret_values: list[str]) -> str:
    for secret in sorted((value for value in secret_values if value), key=len, reverse=True):
        text = text.replace(secret, "[REDACTED]")
    text = re.sub(
        r"(?i)(postgres(?:ql)?://[^:/\s@]+:)[^@\s/]+(@)",
        r"\1[REDACTED]\2",
        text,
    )
    text = re.sub(
        r"(?i)(password\s*[=:]\s*)[^\s,;]+",
        r"\1[REDACTED]",
        text,
    )
    return text


def output_text(value: str | bytes | None) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return value or ""


def parse_json_output(text: str) -> Any:
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        for index, character in enumerate(text):
            if character in "[{":
                try:
                    return json.loads(text[index:])
                except json.JSONDecodeError:
                    continue
    raise ValueError("CLI output was not valid JSON")


def find_records(payload: Any, collection_name: str) -> list[dict[str, Any]] | None:
    if isinstance(payload, list):
        if all(isinstance(item, dict) for item in payload):
            return payload
        for item in payload:
            found = find_records(item, collection_name)
            if found is not None:
                return found
        return None
    if isinstance(payload, dict):
        collection = payload.get(collection_name)
        if isinstance(collection, list) and all(
            isinstance(item, dict) for item in collection
        ):
            return collection
        for value in payload.values():
            found = find_records(value, collection_name)
            if found is not None:
                return found
    return None


def function_rows(functions: list[dict[str, Any]]) -> str:
    if not functions:
        return "The API returned an empty function list."
    lines = []
    for function in functions:
        name = function.get("slug") or function.get("name") or "(unnamed)"
        status = (
            function.get("status")
            or function.get("deployment_status")
            or function.get("state")
            or "not provided"
        )
        lines.append(f"{name}: {status}")
    return "\n".join(lines)


def compact(text: str, limit: int = 2500) -> str:
    cleaned = text.strip()
    if len(cleaned) > limit:
        return cleaned[:limit] + "\n[truncated]"
    return cleaned or "(no response text)"


class Validation:
    def __init__(self) -> None:
        self.checks: list[dict[str, Any]] = []
        self.cli_available = shutil.which("supabase") is not None
        self.project_ref = os.environ.get("SUPABASE_PROJECT_ID", "")
        self.access_token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
        self.db_password = os.environ.get("SUPABASE_DB_PASSWORD", "")
        self.db_pooler_url = os.environ.get("SUPABASE_DB_POOLER_URL", "")
        self.secret_values = [
            self.access_token,
            self.db_password,
            self.project_ref,
            self.db_pooler_url,
        ]

    def add(
        self,
        name: str,
        status: str,
        operation: str,
        command: str,
        expected: str,
        response: str,
        *,
        critical: bool = True,
    ) -> None:
        response = redact(response, self.secret_values)
        check = {
            "name": name,
            "status": status,
            "operation": operation,
            "command": command,
            "expected": expected,
            "response": response,
            "troubleshooting": TROUBLESHOOTING[name],
            "critical": critical,
        }
        self.checks.append(check)
        print(
            f"[{status}] {name}\n"
            f"Operation: {operation}\n"
            f"Command: {command}\n"
            f"Check: {expected}\n"
            f"Response: {response}\n"
            f"Troubleshooting: {TROUBLESHOOTING[name]}\n"
        )

    def execute(
        self,
        name: str,
        operation: str,
        display_command: str,
        arguments: list[str],
        required: list[tuple[str, str]],
    ) -> subprocess.CompletedProcess[str] | None:
        missing = [secret_name for secret_name, value in required if not value]
        if missing:
            self.add(
                name,
                "BLOCKED",
                operation,
                display_command,
                "Required credentials are present and the read-only command succeeds.",
                "Not run; missing: " + ", ".join(missing),
            )
            return None
        if (
            any(secret_name == "SUPABASE_PROJECT_ID" for secret_name, _ in required)
            and self.project_ref
            and not PROJECT_REF_PATTERN.fullmatch(self.project_ref)
        ):
            self.add(
                name,
                "BLOCKED",
                operation,
                display_command,
                "The configured project ref is valid before making a remote request.",
                "Not run; SUPABASE_PROJECT_ID is not a 20-character lowercase project ref.",
            )
            return None
        if not self.cli_available:
            self.add(
                name,
                "BLOCKED",
                operation,
                display_command,
                "The Supabase CLI command completes successfully.",
                "Not run; the supabase executable is unavailable.",
            )
            return None

        print(
            f"[RUNNING] {name}\n"
            f"Operation: {operation}\n"
            f"Command: {display_command}\n",
            flush=True,
        )
        try:
            result = subprocess.run(
                arguments,
                capture_output=True,
                check=False,
                text=True,
                timeout=240,
            )
        except subprocess.TimeoutExpired as error:
            response = output_text(error.stdout) + "\n" + output_text(error.stderr)
            self.add(
                name,
                "FAIL",
                operation,
                display_command,
                "The read-only Supabase command completes within four minutes.",
                "Command timed out.\n" + compact(redact(response, self.secret_values)),
            )
            return None
        except OSError as error:
            self.add(
                name,
                "FAIL",
                operation,
                display_command,
                "The Supabase CLI can be started.",
                f"Could not start command: {error}",
            )
            return None

        return result

    def record_command_result(
        self,
        name: str,
        operation: str,
        display_command: str,
        expected: str,
        result: subprocess.CompletedProcess[str] | None,
        success_response: str | None = None,
    ) -> None:
        if result is None:
            return
        if result.returncode == 0:
            response = success_response or compact(result.stdout)
            status = "PASS"
        else:
            response = compact(result.stderr or result.stdout)
            status = "FAIL"
        self.add(
            name,
            status,
            operation,
            display_command,
            expected,
            response,
        )

    def check_secrets(self) -> None:
        values = {
            "SUPABASE_ACCESS_TOKEN": self.access_token,
            "SUPABASE_PROJECT_ID": self.project_ref,
            "SUPABASE_DB_PASSWORD": self.db_password,
        }
        missing = [name for name, value in values.items() if not value]
        self.add(
            "GitHub Secrets",
            "FAIL" if missing else "PASS",
            "Check that the three required GitHub secrets were injected into this job without printing their values.",
            "Check environment variables: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_ID, SUPABASE_DB_PASSWORD",
            "All three secret values are non-empty.",
            "Missing: " + ", ".join(missing) if missing else "All three required secrets are available; values were not logged.",
        )

    def check_cli(self) -> None:
        setup_outcome = os.environ.get("CLI_SETUP_OUTCOME", "unknown")
        if not self.cli_available:
            self.add(
                "Supabase CLI",
                "FAIL",
                "Install and version-check the Supabase CLI.",
                "supabase --version",
                f"Supabase CLI {CLI_VERSION} is installed.",
                f"setup-cli outcome: {setup_outcome}; supabase executable not found.",
            )
            return
        print(
            "[RUNNING] Supabase CLI\n"
            "Operation: Install the pinned Supabase CLI and confirm its version.\n"
            "Command: supabase --version\n",
            flush=True,
        )
        try:
            result = subprocess.run(
                ["supabase", "--version"],
                capture_output=True,
                check=False,
                text=True,
                timeout=30,
            )
        except (OSError, subprocess.TimeoutExpired) as error:
            self.add(
                "Supabase CLI",
                "FAIL",
                "Install the pinned Supabase CLI and confirm its version.",
                "supabase --version",
                f"Supabase CLI {CLI_VERSION} is installed and setup completed.",
                f"Could not validate CLI version: {error}",
            )
            return
        actual = result.stdout.strip()
        if result.returncode != 0:
            status = "FAIL"
        elif actual != CLI_VERSION or setup_outcome != "success":
            status = "FAIL"
        else:
            status = "PASS"
        response = (
            f"setup-cli outcome: {setup_outcome}; reported version: "
            f"{actual or compact(result.stderr)}"
        )
        self.add(
            "Supabase CLI",
            status,
            "Install the pinned Supabase CLI and confirm its version.",
            "supabase --version",
            f"Supabase CLI {CLI_VERSION} is installed and setup completed.",
            response,
        )

    def check_authentication_and_project(self) -> None:
        by_name = {check["name"]: check for check in self.checks}
        evidence = [
            name
            for name in ("Database Read Query", "Edge Functions Access")
            if by_name.get(name, {}).get("status") == "PASS"
        ]
        blocked = any(
            by_name.get(name, {}).get("status") == "BLOCKED"
            for name in ("Database Read Query", "Edge Functions Access")
        )
        status = "PASS" if evidence else ("BLOCKED" if blocked else "FAIL")
        operation = (
            "Verify SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID through read-only APIs "
            "that target this project directly."
        )
        command = (
            "supabase db query --read-only; "
            "supabase functions list --remote=<project-ref>"
        )
        response = (
            "Token authenticated and the configured project was accessible through: "
            + ", ".join(evidence)
            if evidence
            else "No project-scoped read operation succeeded; inspect the database and Edge Functions checks."
        )
        self.add(
            "Supabase Authentication",
            status,
            operation,
            command,
            "At least one project-scoped read-only API accepts the supplied token.",
            response,
        )
        self.add(
            "Project Access",
            status,
            "Verify access to the configured project without listing unrelated projects.",
            command,
            "At least one read-only operation succeeds against SUPABASE_PROJECT_ID.",
            response,
        )

    def check_database_connection(self) -> None:
        by_name = {check["name"]: check for check in self.checks}
        read_query_succeeded = (
            by_name.get("Database Read Query", {}).get("status") == "PASS"
        )
        if not self.db_pooler_url and read_query_succeeded:
            self.add(
                "Database Connection",
                "PASS",
                "Confirm PostgreSQL connectivity using the successful read-only database query.",
                "supabase db query --remote=<project-ref> --read-only --output-format json",
                "A read-only query reaches the configured Supabase database.",
                (
                    "The read-only query confirmed database connectivity. The direct password-based "
                    "pg_dump check was not attempted because SUPABASE_DB_POOLER_URL was not provided; "
                    "set it to validate database-password authentication too."
                ),
            )
            return

        operation = (
            "Use the supplied database password to read the public schema with pg_dump; "
            "the dump is temporary and its contents are not printed or uploaded."
        )
        remote_target = self.db_pooler_url or self.project_ref
        remote_display = "<pooler-url>" if self.db_pooler_url else "<project-ref>"
        command = f"supabase db dump --remote={remote_display}"
        if not self.db_pooler_url:
            command += " --password [REDACTED]"
        command += " --schema public --file <temporary-file>"
        required = [
            ("SUPABASE_ACCESS_TOKEN", self.access_token),
            ("SUPABASE_PROJECT_ID", self.project_ref),
            ("SUPABASE_DB_PASSWORD", self.db_password),
        ]
        if self.project_ref and not PROJECT_REF_PATTERN.fullmatch(self.project_ref):
            self.add(
                "Database Connection",
                "BLOCKED",
                operation,
                command,
                "A schema-only read succeeds using the configured database password.",
                "Not run because SUPABASE_PROJECT_ID is malformed.",
            )
            return
        if self.db_pooler_url:
            parsed_url = urlsplit(self.db_pooler_url)
            if (
                parsed_url.scheme not in ("postgres", "postgresql")
                or not parsed_url.hostname
                or not parsed_url.username
                or not parsed_url.password
            ):
                self.add(
                    "Database Connection",
                    "FAIL",
                    operation,
                    command,
                    "A schema-only read succeeds using a complete database pooler URL.",
                    "SUPABASE_DB_POOLER_URL must include a PostgreSQL scheme, host, user, and password.",
                )
                return
            if unquote(parsed_url.password) != self.db_password:
                self.add(
                    "Database Connection",
                    "FAIL",
                    operation,
                    command,
                    "The pooler URL uses the configured database password.",
                    "The password embedded in SUPABASE_DB_POOLER_URL does not match SUPABASE_DB_PASSWORD.",
                )
                return
        with tempfile.TemporaryDirectory(prefix="supabase-readonly-check-") as directory:
            dump_path = Path(directory) / "public-schema.sql"
            arguments = [
                "supabase",
                "db",
                "dump",
                f"--remote={remote_target}",
            ]
            if not self.db_pooler_url:
                arguments.extend(["--password", self.db_password])
            arguments.extend(
                [
                    "--schema",
                    "public",
                    "--file",
                    str(dump_path),
                ]
            )
            result = self.execute(
                "Database Connection",
                operation,
                command,
                arguments,
                required,
            )
            if result is None:
                return
            if result.returncode != 0:
                self.record_command_result(
                    "Database Connection",
                    operation,
                    command,
                    "A schema-only read succeeds using the configured database password.",
                    result,
                )
                return
            if not dump_path.is_file() or dump_path.stat().st_size == 0:
                self.add(
                    "Database Connection",
                    "FAIL",
                    operation,
                    command,
                    "The schema-only dump completes and returns schema metadata.",
                    "CLI exited successfully but did not produce a non-empty schema dump.",
                )
                return
            content = dump_path.read_text(encoding="utf-8", errors="replace")
            table_count = len(re.findall(r"^CREATE TABLE\b", content, re.MULTILINE))
            self.add(
                "Database Connection",
                "PASS",
                operation,
                command,
                "A schema-only read succeeds using the configured database password.",
                f"Read-only dump succeeded ({dump_path.stat().st_size} bytes; "
                f"{table_count} CREATE TABLE statements). Dump contents were not logged.",
            )

    def check_database_query(self) -> None:
        operation = (
            "Run a fixed SELECT query through the Supabase CLI in an explicitly read-only "
            "transaction and retrieve database name, role, version, and schema."
        )
        command = (
            "supabase db query --remote=<project-ref> --read-only --output-format json "
            f'"{QUERY}"'
        )
        result = self.execute(
            "Database Read Query",
            operation,
            command,
            [
                "supabase",
                "db",
                "query",
                f"--remote={self.project_ref}",
                "--read-only",
                "--output-format",
                "json",
                QUERY,
            ],
            [
                ("SUPABASE_ACCESS_TOKEN", self.access_token),
                ("SUPABASE_PROJECT_ID", self.project_ref),
            ],
        )
        if result is None:
            return
        if result.returncode != 0:
            self.record_command_result(
                "Database Read Query",
                operation,
                command,
                "The read-only SELECT completes and returns database information.",
                result,
            )
            return
        self.add(
            "Database Read Query",
            "PASS",
            operation,
            command,
            "The read-only SELECT completes and returns database information.",
            compact(result.stdout),
        )

    def check_functions(self) -> None:
        operation = (
            "Call the Edge Functions listing API without deploying, updating, or deleting functions."
        )
        command = "supabase functions list --remote=<project-ref> --output-format json"
        result = self.execute(
            "Edge Functions Listing",
            operation,
            command,
            [
                "supabase",
                "functions",
                "list",
                f"--remote={self.project_ref}",
                "--output-format",
                "json",
            ],
            [
                ("SUPABASE_ACCESS_TOKEN", self.access_token),
                ("SUPABASE_PROJECT_ID", self.project_ref),
            ],
        )
        if result is None:
            self.add(
                "Edge Functions Access",
                "BLOCKED",
                operation,
                command,
                "The token can read the project's Edge Functions service.",
                "Not verified because the listing command could not be run.",
            )
            return
        if result.returncode != 0:
            self.record_command_result(
                "Edge Functions Listing",
                operation,
                command,
                "The API returns the deployed Edge Functions.",
                result,
            )
            self.add(
                "Edge Functions Access",
                "FAIL",
                operation,
                command,
                "The token can read the project's Edge Functions service.",
                "Function listing failed; check edge_functions_read and project access.",
            )
            return
        try:
            functions = find_records(parse_json_output(result.stdout), "functions")
        except ValueError as error:
            functions = None
            parse_error = str(error)
        else:
            parse_error = ""
        if functions is None:
            self.add(
                "Edge Functions Listing",
                "FAIL",
                operation,
                command,
                "The API returns a parseable list of deployed Edge Functions.",
                f"Could not parse the function list: {parse_error or 'no function records found'}",
            )
            self.add(
                "Edge Functions Access",
                "FAIL",
                operation,
                command,
                "The token can read the project's Edge Functions service.",
                "The response could not be validated as a function list.",
            )
            return
        summary = f"Retrieved {len(functions)} function(s):\n{function_rows(functions)}"
        self.add(
            "Edge Functions Listing",
            "PASS",
            operation,
            command,
            "The API returns a parseable list of deployed Edge Functions.",
            summary,
        )
        self.add(
            "Edge Functions Access",
            "PASS",
            operation,
            command,
            "The token can read the project's Edge Functions service.",
            "Function list request succeeded; edge_functions_read is available.",
        )

    def check_permissions(self) -> None:
        by_name = {check["name"]: check["status"] for check in self.checks}
        required = (
            "Supabase Authentication",
            "Project Access",
            "Database Read Query",
            "Edge Functions Access",
        )
        verified = all(by_name.get(name) == "PASS" for name in required)
        self.add(
            "Required Permissions",
            "PASS" if verified else "FAIL",
            "Infer required non-mutating Supabase permissions from successful API operations.",
            "db query --read-only; functions list",
            "Read scopes database_read and edge_functions_read are available for the selected project.",
            (
                "Verified read scopes: database_read, edge_functions_read. "
                "The workflow uses project-scoped endpoints and does not require projects_read. "
                "Deployment/write scopes are intentionally not probed."
                if verified
                else "One or more read-only permission checks failed; see their individual results."
            ),
        )

    def write_report(self) -> int:
        failed = sum(
            check["critical"] and check["status"] != "PASS"
            for check in self.checks
        )
        summary_rows = [
            ("GitHub Secrets", "Available", "GitHub Secrets"),
            ("Supabase Authentication", "Connected", "Supabase Authentication"),
            ("Project Access", "Verified", "Project Access"),
            ("Database Connection", "Successful", "Database Connection"),
            ("Database Read Query", "Successful", "Database Read Query"),
            ("Edge Functions Access", "Verified", "Edge Functions Access"),
            ("Edge Functions Listing", "Successful", "Edge Functions Listing"),
            ("Required Permissions", "Verified (read-only scopes)", "Required Permissions"),
        ]
        by_name = {check["name"]: check for check in self.checks}

        lines = [
            "# Supabase connectivity validation",
            "",
            f"CLI version: `{CLI_VERSION}`  ",
            (
                "Project ref: **provided (value withheld)**  "
                if self.project_ref
                else "Project ref: **missing**  "
            ),
            "Mode: **Validation only** — no database or Edge Function changes are made.",
            "",
            "## Detailed execution report",
            "",
        ]
        for check in self.checks:
            lines.extend(
                [
                    f"### {html.escape(check['name'])}: **{check['status']}**",
                    "",
                    f"- **Operation:** {html.escape(check['operation'])}",
                    f"- **Command:** <code>{html.escape(check['command'])}</code>",
                    f"- **Checks:** {html.escape(check['expected'])}",
                    "- **Response:**",
                    "",
                    "<pre>",
                    html.escape(check["response"]),
                    "</pre>",
                    f"- **Troubleshooting:** {html.escape(check['troubleshooting'])}",
                    "",
                ]
            )
        lines.extend(
            [
                "## Final validation summary",
                "",
                "| Validation | Expected Result | Status |",
                "|---|---|---|",
            ]
        )
        for label, expected, check_name in summary_rows:
            check = by_name.get(check_name)
            status = (
                "PASS"
                if check and check["status"] == "PASS"
                else "FAIL"
            )
            lines.append(f"| {label} | {expected} | **{status}** |")
        lines.extend(
            [
                "",
                "### Permission scope limitation",
                "",
                "The workflow verifies only read permissions. It does not test "
                "`edge_functions_write`, `edge_functions_secrets_write`, or database-write scopes: "
                "Supabase exposes no non-mutating check that proves those permissions, and attempting "
                "a deployment or secret/database write would violate this workflow's validation-only "
                "requirement.",
                "",
                f"Critical validation failures: **{failed}**",
            ]
        )
        report = "\n".join(lines) + "\n"
        summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary_path:
            with Path(summary_path).open("a", encoding="utf-8") as summary:
                summary.write(report)

        runner_temp = Path(os.environ.get("RUNNER_TEMP", tempfile.gettempdir()))
        runner_temp.mkdir(parents=True, exist_ok=True)
        (runner_temp / "supabase-connectivity-report.md").write_text(
            report,
            encoding="utf-8",
        )
        github_output = os.environ.get("GITHUB_OUTPUT")
        if github_output:
            with Path(github_output).open("a", encoding="utf-8") as output:
                output.write(f"critical_failures={failed}\n")
        print(f"Critical validation failures: {failed}")
        return failed

    def run(self) -> int:
        self.check_secrets()
        self.check_cli()
        self.check_database_query()
        self.check_database_connection()
        self.check_functions()
        self.check_authentication_and_project()
        self.check_permissions()
        return self.write_report()


if __name__ == "__main__":
    raise SystemExit(Validation().run())
