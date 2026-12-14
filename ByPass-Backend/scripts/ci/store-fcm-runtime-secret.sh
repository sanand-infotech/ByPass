#!/usr/bin/env bash
set -euo pipefail

PROJECT_REF="${1:?Usage: scripts/ci/store-fcm-runtime-secret.sh <project-ref>}"
: "${FCM_SERVICE_ACCOUNT_JSON:?FCM_SERVICE_ACCOUNT_JSON is required}"

TEMP_ROOT="${RUNNER_TEMP:-/tmp}"
secret_file="$(mktemp "$TEMP_ROOT/supabase-runtime-secrets.XXXXXX")"
trap 'rm -f "$secret_file"' EXIT
chmod 600 "$secret_file"

python3 - "$secret_file" <<'PY'
import base64
import json
import os
import sys
from pathlib import Path

raw = os.environ["FCM_SERVICE_ACCOUNT_JSON"]
account = json.loads(raw)
required = ("project_id", "client_email", "private_key")
if not isinstance(account, dict) or any(
    not isinstance(account.get(field), str) or not account[field]
    for field in required
):
    raise SystemExit("FCM_SERVICE_ACCOUNT_JSON is missing required fields")

encoded = base64.b64encode(raw.encode("utf-8")).decode("ascii")
Path(sys.argv[1]).write_text(f"FCM_SERVICE_ACCOUNT_JSON_BASE64={encoded}\n")
PY

supabase secrets set --env-file "$secret_file" --remote="$PROJECT_REF"
