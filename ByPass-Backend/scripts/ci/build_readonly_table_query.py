#!/usr/bin/env python3
"""Validate a live table selection and build a bounded, read-only SELECT."""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

from validate_supabase_connectivity import parse_json_output

PROJECT_REF_PATTERN = re.compile(r"[a-z0-9]{20}")
MAX_IDENTIFIER_LENGTH = 63
MAX_COLUMNS = 100
MAX_ROWS = 100


class PlanError(Exception):
    pass


def extract_rows(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        if all(isinstance(item, dict) for item in payload):
            return payload
        for item in payload:
            try:
                return extract_rows(item)
            except PlanError:
                continue
    elif isinstance(payload, dict):
        for key in ("rows", "data", "results"):
            if key in payload:
                try:
                    return extract_rows(payload[key])
                except PlanError:
                    continue
        for value in payload.values():
            try:
                return extract_rows(value)
            except PlanError:
                continue
    raise PlanError("Supabase CLI returned an unexpected JSON query result.")


def quote_identifier(value: str) -> str:
    if not value or "\x00" in value or len(value) > MAX_IDENTIFIER_LENGTH:
        raise PlanError("Database identifiers must be between 1 and 63 characters.")
    return '"' + value.replace('"', '""') + '"'


def quote_literal(value: str) -> str:
    if "\x00" in value:
        raise PlanError("Database identifiers cannot contain a null byte.")
    return "'" + value.replace("'", "''") + "'"


def run_readonly_query(project_ref: str, query: str) -> list[dict[str, Any]]:
    result = subprocess.run(
        [
            "supabase",
            "db",
            "query",
            f"--remote={project_ref}",
            "--read-only",
            "--output-format",
            "json",
            query,
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if result.returncode:
        message = (result.stderr or result.stdout).strip()
        token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
        if token:
            message = message.replace(token, "[REDACTED]")
        raise PlanError(
            "Supabase read-only metadata query failed: "
            + (message[:1800] or f"CLI exited with {result.returncode}.")
        )
    try:
        return extract_rows(parse_json_output(result.stdout))
    except ValueError as error:
        raise PlanError(str(error)) from error


def build_plan(
    *,
    project_ref: str,
    environment: str,
    database: str,
    schema: str,
    table: str,
    columns_json: str,
    row_limit: str,
) -> dict[str, Any]:
    if not PROJECT_REF_PATTERN.fullmatch(project_ref):
        raise PlanError("The selected Supabase project ref is invalid.")
    if not environment or not database or not schema or not table:
        raise PlanError("Environment, database, schema, and table are required.")

    try:
        columns = json.loads(columns_json)
    except json.JSONDecodeError as error:
        raise PlanError("Selected columns must be a JSON array.") from error
    if (
        not isinstance(columns, list)
        or not columns
        or len(columns) > MAX_COLUMNS
        or any(not isinstance(column, str) for column in columns)
        or len(set(columns)) != len(columns)
    ):
        raise PlanError(f"Select between 1 and {MAX_COLUMNS} unique columns.")

    try:
        limit = int(row_limit)
    except (TypeError, ValueError) as error:
        raise PlanError("Row limit must be a whole number between 1 and 100.") from error
    if not 1 <= limit <= MAX_ROWS:
        raise PlanError(f"Row limit must be between 1 and {MAX_ROWS}.")

    for identifier in (database, schema, table, *columns):
        quote_identifier(identifier)

    database_rows = run_readonly_query(
        project_ref,
        """
        SELECT datname AS database_name
        FROM pg_database
        WHERE datallowconn
          AND NOT datistemplate
          AND has_database_privilege(current_user, oid, 'CONNECT')
        ORDER BY datname
        """,
    )
    available_databases = {
        row.get("database_name") or row.get("datname") for row in database_rows
    }
    if database not in available_databases:
        raise PlanError(
            "The selected database is not currently available to the read-only "
            "connection. Refresh the portal's database list and try again."
        )

    current_rows = run_readonly_query(
        project_ref, "SELECT current_database() AS database_name"
    )
    current_database = current_rows[0].get("database_name") if current_rows else None
    if database != current_database:
        raise PlanError(
            "The selected database is not the database targeted by this Supabase "
            "project's query connection."
        )

    column_rows = run_readonly_query(
        project_ref,
        f"""
        SELECT c.column_name
        FROM information_schema.columns AS c
        JOIN information_schema.tables AS t
          ON t.table_catalog = c.table_catalog
         AND t.table_schema = c.table_schema
         AND t.table_name = c.table_name
        WHERE c.table_catalog = current_database()
          AND c.table_schema = {quote_literal(schema)}
          AND c.table_name = {quote_literal(table)}
          AND t.table_type = 'BASE TABLE'
        ORDER BY c.ordinal_position
        """,
    )
    available_columns = {
        row.get("column_name") for row in column_rows if isinstance(row.get("column_name"), str)
    }
    if not available_columns:
        raise PlanError(
            "The selected table was not found as a base table in the live database."
        )
    missing_columns = sorted(set(columns) - available_columns)
    if missing_columns:
        raise PlanError(
            "Selected column(s) are no longer available: "
            + ", ".join(missing_columns)
            + ". Refresh the portal and review the selection."
        )

    select_permission_rows = run_readonly_query(
        project_ref,
        f"""
        SELECT has_table_privilege(
            current_user,
            format('%I.%I', {quote_literal(schema)}, {quote_literal(table)}),
            'SELECT'
        ) AS can_select
        """,
    )
    can_select = (
        select_permission_rows[0].get("can_select")
        if select_permission_rows
        else None
    )
    if can_select is not True and not (
        isinstance(can_select, str) and can_select.lower() in {"true", "t"}
    ):
        raise PlanError(
            "The Supabase read-only query role does not have SELECT permission "
            "on the selected table."
        )

    sql = (
        "SELECT "
        + ", ".join(quote_identifier(column) for column in columns)
        + f" FROM {quote_identifier(schema)}.{quote_identifier(table)}"
        + f" LIMIT {limit};"
    )
    plan = {
        "operation": "SELECT",
        "environment": environment,
        "project_ref": project_ref,
        "database": database,
        "schema": schema,
        "table": table,
        "columns": columns,
        "row_limit": limit,
        "sql": sql,
    }
    canonical = json.dumps(plan, sort_keys=True, separators=(",", ":"))
    plan["fingerprint"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return plan


def append_summary(plan: dict[str, Any], summary_path: str) -> None:
    def code(value: str) -> str:
        return "`" + value.replace("`", "&#96;").replace("|", "&#124;") + "`"

    content = (
        "## Proposed read-only database query\n\n"
        f"- **Environment:** {code(plan['environment'])}\n"
        f"- **Database:** {code(plan['database'])}\n"
        f"- **Table:** {code(plan['schema'] + '.' + plan['table'])}\n"
        f"- **Operation:** {code('SELECT')}\n"
        f"- **Columns:** {', '.join(code(column) for column in plan['columns'])}\n"
        f"- **Maximum rows:** {plan['row_limit']}\n"
        f"- **Plan fingerprint:** {code(plan['fingerprint'])}\n"
        "- **Execution:** not performed in the proposal job.\n\n"
        "<details open><summary>Exact SQL to be reviewed</summary>\n\n"
        f"<pre>{html.escape(plan['sql'])}</pre>\n\n</details>\n\n"
        "Execution waits for an authorized reviewer to approve the protected "
        "GitHub Environment. Rejecting or cancelling the deployment runs no query.\n"
    )
    with Path(summary_path).open("a", encoding="utf-8") as summary:
        summary.write(content)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--project-ref", required=True)
    parser.add_argument("--environment", required=True)
    parser.add_argument("--database", required=True)
    parser.add_argument("--schema", required=True)
    parser.add_argument("--table", required=True)
    parser.add_argument("--columns-json", required=True)
    parser.add_argument("--row-limit", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--sql-file", required=True)
    parser.add_argument("--summary", action="store_true")
    parser.add_argument("--quiet", action="store_true")
    arguments = parser.parse_args()

    try:
        plan = build_plan(
            project_ref=arguments.project_ref,
            environment=arguments.environment,
            database=arguments.database,
            schema=arguments.schema,
            table=arguments.table,
            columns_json=arguments.columns_json,
            row_limit=arguments.row_limit,
        )
    except (PlanError, subprocess.TimeoutExpired, OSError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1

    Path(arguments.manifest).write_text(
        json.dumps(plan, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    Path(arguments.sql_file).write_text(plan["sql"] + "\n", encoding="utf-8")
    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with Path(output_path).open("a", encoding="utf-8") as output:
            output.write(f"fingerprint={plan['fingerprint']}\n")
    if arguments.summary:
        summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
        if not summary_path:
            raise SystemExit("GITHUB_STEP_SUMMARY is required to write the proposal.")
        append_summary(plan, summary_path)
    if not arguments.quiet:
        print(
            f"Validated read-only proposal for {plan['database']}:"
            f"{plan['schema']}.{plan['table']} ({len(plan['columns'])} columns, "
            f"limit {plan['row_limit']})."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
