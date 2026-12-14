"""Render a read-only proposal for deploying one Edge Function."""

from __future__ import annotations

import argparse
import hashlib
import html
import importlib.util
import json
import os
import re
from pathlib import Path


SECRET_NAME = "FCM_SERVICE_ACCOUNT_JSON_BASE64"


def load_config(root: Path) -> dict:
    config_script = root / "scripts/ci/function-config.py"
    spec = importlib.util.spec_from_file_location("function_config", config_script)
    if spec is None or spec.loader is None:
        raise SystemExit("Unable to load the function configuration reader.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load(str(root / "supabase/config.jsonc"))


def digest_files(paths: list[Path], root: Path) -> tuple[str, list[dict[str, str]]]:
    records = []
    digest = hashlib.sha256()
    for path in sorted(paths):
        relative = path.relative_to(root).as_posix()
        content = path.read_bytes()
        file_hash = hashlib.sha256(content).hexdigest()
        records.append({"path": relative, "sha256": file_hash})
        digest.update(relative.encode("utf-8"))
        digest.update(b"\0")
        digest.update(content)
        digest.update(b"\0")
    return digest.hexdigest(), records


def read_live_function(path: Path | None, slug: str) -> dict | None:
    if path is None:
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        payload = next((value for value in payload.values() if isinstance(value, list)), [])
    return next(
        (item for item in payload if (item.get("slug") or item.get("name")) == slug),
        None,
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--function", required=True)
    parser.add_argument("--environment", required=True)
    parser.add_argument("--project-ref", required=True)
    parser.add_argument("--allow-config-change", action="store_true")
    parser.add_argument("--live-json", type=Path)
    parser.add_argument("--manifest", type=Path)
    args = parser.parse_args()

    if not re.fullmatch(r"[a-zA-Z0-9_-]+", args.function):
        raise SystemExit("Invalid function slug.")
    root = Path.cwd()
    function_dir = root / "supabase/functions" / args.function
    entrypoint = function_dir / "index.ts"
    if not entrypoint.is_file():
        raise SystemExit(f"Function does not exist: {entrypoint.relative_to(root)}")

    source_paths = [path for path in function_dir.rglob("*") if path.is_file()]
    shared_dir = root / "supabase/functions/_shared"
    if shared_dir.is_dir():
        source_paths.extend(path for path in shared_dir.rglob("*") if path.is_file())
    config_path = root / "supabase/config.jsonc"
    source_paths.append(config_path)
    source_hash, files = digest_files(source_paths, root)

    config = load_config(root)
    desired_jwt = config.get("functions", {}).get(args.function, {}).get("verify_jwt", True)
    live = read_live_function(args.live_json, args.function)
    plan = {
        "function": args.function,
        "environment": args.environment,
        "project_ref": args.project_ref,
        "commit": os.environ.get("GITHUB_SHA", "local"),
        "source_sha256": source_hash,
        "files": files,
        "desired_verify_jwt": desired_jwt,
        "runtime_secret_update": SECRET_NAME if args.function == "trips_notifications" else None,
    }
    fingerprint = hashlib.sha256(
        json.dumps(plan, sort_keys=True).encode("utf-8")
    ).hexdigest()
    plan["fingerprint"] = fingerprint
    if args.manifest:
        args.manifest.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")

    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with Path(output_path).open("a", encoding="utf-8") as output:
            output.write(f"fingerprint={fingerprint}\n")

    lines = [
        f"## Proposed Edge Function deployment: `{html.escape(args.function)}`",
        "",
        f"- **Environment:** `{html.escape(args.environment)}`",
        f"- **Supabase project:** `{html.escape(args.project_ref)}`",
        f"- **Commit:** `{plan['commit'][:12]}`",
        f"- **Source fingerprint:** `{source_hash}`",
        f"- **`verify_jwt` to deploy:** `{str(desired_jwt).lower()}`",
    ]
    if args.live_json is None:
        lines.append("- **Current remote state:** unavailable before approval; no remote change has been made.")
    elif live is None:
        lines.append("- **Current remote state:** this function is not currently deployed.")
    else:
        live_jwt = live.get("verify_jwt", "unknown")
        lines.append(
            f"- **Current remote state:** version `{live.get('version', 'unknown')}`, "
            f"status `{live.get('status', 'unknown')}`, `verify_jwt` `{live_jwt}`."
        )
        if str(live_jwt).lower() not in ("unknown", str(desired_jwt).lower()):
            if args.allow_config_change:
                lines.append("- **Configuration change:** approved by the `allow_config_change` workflow input.")
            else:
                lines.append("- **Configuration change:** deployment will stop unless `allow_config_change` is selected.")
    if plan["runtime_secret_update"]:
        lines.append(
            f"- **Runtime secret:** `{SECRET_NAME}` will be updated; its value is not displayed."
        )
    lines.extend(["", "### Source files included", ""])
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    lines.extend(
        f"- [`{html.escape(file['path'])}`](https://github.com/{repository}/blob/{plan['commit']}/{file['path']}) "
        f"— SHA-256 `{file['sha256'][:12]}`"
        for file in files
    )
    lines.extend(
        [
            "",
            "This proposal is read-only. Deployment starts only after approval in the selected protected GitHub Environment.",
            "",
        ]
    )
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with Path(summary_path).open("a", encoding="utf-8") as summary:
            summary.write("\n".join(lines))
    else:
        print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
