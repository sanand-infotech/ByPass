"""Render a read-only Supabase deployment proposal and fingerprint its contents."""

import argparse
import hashlib
import html
import importlib.util
import json
import os
import re
from pathlib import Path


MIGRATION_PATTERN = re.compile(r"\b([0-9]{8,}_[A-Za-z0-9_]+\.sql)\b")
LEGACY_FUNCTIONS = {"get_location_from_address"}
RUNTIME_SECRET = "FCM_SERVICE_ACCOUNT_JSON_BASE64"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_config(root: Path) -> dict:
    config_script = Path(__file__).with_name("function-config.py")
    spec = importlib.util.spec_from_file_location("function_config", config_script)
    if spec is None or spec.loader is None:
        raise SystemExit("Unable to load the function configuration reader.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load(str(root / "supabase/config.jsonc"))


def collect_plan(
    dry_run: str, project_ref: str, commit: str, root: Path = Path(".")
) -> tuple[dict, list[tuple[str, str]]]:
    migrations_root = root / "supabase/migrations"
    migration_names = sorted(set(MIGRATION_PATTERN.findall(dry_run)))
    migrations = []
    migration_sql = []
    for name in migration_names:
        path = migrations_root / name
        if not path.is_file():
            raise SystemExit(f"Dry-run references a migration not found in the repository: {name}")
        sql = path.read_text(encoding="utf-8")
        migrations.append({"name": name, "sha256": sha256(sql.encode("utf-8"))})
        migration_sql.append((name, sql))

    functions_root = root / "supabase/functions"
    config = load_config(root)
    functions = []
    for entrypoint in sorted(functions_root.glob("*/index.ts")):
        slug = entrypoint.parent.name
        if slug.startswith("_") or slug in LEGACY_FUNCTIONS:
            continue
        files = []
        for path in sorted(entrypoint.parent.rglob("*")):
            if path.is_file():
                relative_path = path.as_posix()
                files.append({"path": relative_path, "sha256": sha256(path.read_bytes())})
        verify_jwt = config.get("functions", {}).get(slug, {}).get("verify_jwt", True)
        functions.append({"slug": slug, "verify_jwt": verify_jwt, "files": files})
    if not functions:
        raise SystemExit("No deployable Edge Functions were found.")

    shared_files = []
    shared_root = functions_root / "_shared"
    if shared_root.is_dir():
        for path in sorted(shared_root.rglob("*")):
            if path.is_file():
                shared_files.append(
                    {
                        "path": path.as_posix(),
                        "sha256": sha256(path.read_bytes()),
                    }
                )
    runtime_configs = []
    for path in (root / "supabase/deno.json", root / "supabase/deno.lock"):
        if path.is_file():
            runtime_configs.append(
                {"path": path.as_posix(), "sha256": sha256(path.read_bytes())}
            )

    config_path = root / "supabase/config.jsonc"
    config_hash = sha256(config_path.read_bytes())
    manifest = {
        "commit": commit,
        "project_ref": project_ref,
        "migrations": migrations,
        "functions": functions,
        "shared_files": shared_files,
        "runtime_configs": runtime_configs,
        "config_sha256": config_hash,
        "runtime_secret_updates": [RUNTIME_SECRET],
    }
    return manifest, migration_sql


def render_summary(
    manifest: dict,
    migration_sql: list[tuple[str, str]],
    project_ref: str,
    commit: str,
) -> str:
    lines = [
        "## Proposed Supabase deployment",
        "",
        f"- **Project:** `{project_ref}`",
        f"- **Commit:** [`{commit[:12]}`](https://github.com/{os.environ.get('GITHUB_REPOSITORY', '')}/commit/{commit})",
        "- **Database:** pending migrations listed below will be applied in order.",
        "- **Edge Functions:** every listed function will be deployed from this commit; the legacy local alias is excluded.",
        f"- **Runtime secret:** `{RUNTIME_SECRET}` will be updated from the GitHub secret; its value is not displayed.",
        f"- **Supabase config:** [`supabase/config.jsonc`](https://github.com/{os.environ.get('GITHUB_REPOSITORY', '')}/blob/{commit}/supabase/config.jsonc) SHA-256 `{manifest['config_sha256']}`.",
        "",
        "### Pending database migrations",
        "",
    ]
    if not migration_sql:
        lines.append("No database migrations are pending.")
    for name, sql in migration_sql:
        lines.extend(
            [
                f"<details><summary><code>{html.escape(name)}</code></summary>",
                "",
                f"<pre>{html.escape(sql)}</pre>",
                "</details>",
                "",
            ]
        )

    lines.extend(
        [
            "### Edge Functions to deploy",
            "",
            "| Function | `verify_jwt` | Source files |",
            "|---|---|---|",
        ]
    )
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    for function in manifest["functions"]:
        files = "<br>".join(
            f"[`{html.escape(item['path'])}`](https://github.com/{repository}/blob/{commit}/{item['path']}) "
            f"— `{item['sha256'][:12]}`"
            for item in function["files"]
        )
        lines.append(
            f"| `{html.escape(function['slug'])}` | `{str(function['verify_jwt']).lower()}` | {files} |"
        )
    if manifest["shared_files"]:
        lines.extend(["", "Shared code included in the function bundles:"])
        lines.extend(
            f"- [`{html.escape(file['path'])}`](https://github.com/{repository}/blob/{commit}/{file['path']}) "
            f"— `{file['sha256'][:12]}`"
            for file in manifest["shared_files"]
        )
    if manifest["runtime_configs"]:
        lines.extend(["", "Function runtime configuration included:"])
        lines.extend(
            f"- [`{html.escape(file['path'])}`](https://github.com/{repository}/blob/{commit}/{file['path']}) "
            f"— `{file['sha256'][:12]}`"
            for file in manifest["runtime_configs"]
        )
    lines.extend(
        [
            "",
            "The proposal is read-only. Execution will wait for approval in the protected GitHub Environment.",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--project-ref", required=True)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()

    dry_run = args.dry_run.read_text(encoding="utf-8")
    commit = os.environ.get("GITHUB_SHA", "local")
    manifest, migration_sql = collect_plan(dry_run, args.project_ref, commit)
    fingerprint = sha256(json.dumps(manifest, sort_keys=True).encode("utf-8"))
    manifest["fingerprint"] = fingerprint
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with Path(output_path).open("a", encoding="utf-8") as output:
            output.write(f"fingerprint={fingerprint}\n")
    if not args.quiet:
        summary = render_summary(manifest, migration_sql, args.project_ref, commit)
        summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary_path:
            with Path(summary_path).open("a", encoding="utf-8") as output:
                output.write(summary)
        else:
            print(summary)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
