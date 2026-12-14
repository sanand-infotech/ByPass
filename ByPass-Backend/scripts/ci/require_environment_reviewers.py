#!/usr/bin/env python3
"""Fail closed unless a GitHub Environment has required reviewers configured."""

from __future__ import annotations

import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


def has_required_reviewers(environment: object) -> bool:
    if not isinstance(environment, dict):
        return False

    rules = environment.get("protection_rules")
    if not isinstance(rules, list):
        return False

    return any(
        isinstance(rule, dict)
        and rule.get("type") == "required_reviewers"
        and isinstance(rule.get("reviewers"), list)
        and len(rule["reviewers"]) > 0
        for rule in rules
    )


def main() -> None:
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    environment_name = os.environ.get("GITHUB_ENVIRONMENT", "")
    token = os.environ.get("GITHUB_TOKEN", "")
    if not repository or not environment_name or not token:
        raise SystemExit(
            "GITHUB_REPOSITORY, GITHUB_ENVIRONMENT, and GITHUB_TOKEN are required "
            "to verify the deployment approval gate."
        )

    url = (
        f"https://api.github.com/repos/{repository}/environments/"
        f"{quote(environment_name, safe='')}"
    )
    request = Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "supabase-deployment-approval-check",
        },
    )

    try:
        with urlopen(request, timeout=15) as response:
            config = json.loads(response.read())
    except HTTPError as error:
        details = error.read().decode("utf-8", errors="replace").strip()
        raise SystemExit(
            f"Could not verify GitHub Environment '{environment_name}' "
            f"(HTTP {error.code}): {details or error.reason}. "
            "Ensure the workflow token has deployments: read permission."
        ) from error
    except URLError as error:
        raise SystemExit(
            f"Could not reach the GitHub API to verify Environment "
            f"'{environment_name}': {error.reason}."
        ) from error
    except json.JSONDecodeError as error:
        raise SystemExit(
            f"GitHub returned invalid JSON while checking Environment "
            f"'{environment_name}'."
        ) from error

    if not has_required_reviewers(config):
        raise SystemExit(
            f"Deployment blocked: GitHub Environment '{environment_name}' has no "
            "required reviewers configured. Add required reviewers in repository "
            "Settings → Environments; no Supabase changes were made."
        )

    print(
        f"GitHub Environment '{environment_name}' has required reviewers. "
        "GitHub's environment protection gate must be passed before this job runs."
    )


if __name__ == "__main__":
    main()
