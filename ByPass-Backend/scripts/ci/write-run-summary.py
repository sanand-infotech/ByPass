#!/usr/bin/env python3
import html
import os
from pathlib import Path


def rows_from_env(name):
    rows = []
    for line in os.environ.get(name, "").splitlines():
        if not line:
            continue
        label, separator, value = line.partition("|")
        if not separator:
            raise SystemExit(f"Invalid {name} row: expected label|value")
        rows.append((label, value))
    return rows


def cell(value):
    return html.escape(value, quote=True).replace("|", "&#124;").replace("\n", "<br>")


summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if not summary_path:
    raise SystemExit("GITHUB_STEP_SUMMARY is not set")

details = [
    ("Workflow", os.environ["SUMMARY_WORKFLOW"]),
    ("Job", os.environ["SUMMARY_JOB"]),
    ("Job result", os.environ["SUMMARY_STATUS"]),
    ("Run", f"{os.environ['GITHUB_RUN_ID']} (attempt {os.environ['GITHUB_RUN_ATTEMPT']})"),
    ("Trigger", os.environ["GITHUB_EVENT_NAME"]),
    ("Actor", os.environ["GITHUB_ACTOR"]),
    ("Ref", os.environ["GITHUB_REF"]),
    ("Commit", os.environ["GITHUB_SHA"]),
    *rows_from_env("SUMMARY_DETAILS"),
]
steps = rows_from_env("SUMMARY_STEPS")

with Path(summary_path).open("a", encoding="utf-8") as summary:
    summary.write("### Run details\n\n| Field | Value |\n|---|---|\n")
    for label, value in details:
        summary.write(f"| {cell(label)} | {cell(value)} |\n")
    summary.write("\n### Step outcomes\n\n| Step | Outcome |\n|---|---|\n")
    for label, value in steps:
        summary.write(f"| {cell(label)} | {cell(value or 'not run')} |\n")
