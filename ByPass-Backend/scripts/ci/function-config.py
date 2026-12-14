"""Prints a function's setting from supabase/config.jsonc (JSON with comments).

  python3 scripts/ci/function-config.py <function> verify_jwt   ->  true | false
"""
import json
import sys
from pathlib import Path


def strip_jsonc(text: str) -> str:
    out, i, n, in_str = [], 0, len(text), False
    while i < n:
        c = text[i]
        if in_str:
            out.append(c)
            if c == "\\":
                out.append(text[i + 1]); i += 2; continue
            if c == '"':
                in_str = False
            i += 1
        elif c == '"':
            in_str = True; out.append(c); i += 1
        elif text.startswith("//", i):
            i = text.find("\n", i); i = n if i == -1 else i
        elif text.startswith("/*", i):
            i = text.index("*/", i) + 2
        else:
            out.append(c); i += 1
    cleaned = "".join(out)
    # Trailing commas before } or ]
    import re
    return re.sub(r",(\s*[}\]])", r"\1", cleaned)


def load(path="supabase/config.jsonc"):
    return json.loads(strip_jsonc(Path(path).read_text(encoding="utf-8")))


if __name__ == "__main__":
    fn, key = sys.argv[1], sys.argv[2]
    value = load().get("functions", {}).get(fn, {}).get(key, True if key == "verify_jwt" else None)
    print(str(value).lower() if isinstance(value, bool) else value)
