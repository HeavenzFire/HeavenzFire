"""JSON-lines-free stdin/stdout adapter for the local Avatar Body service."""
from __future__ import annotations

import json
import sys

from .body_state import BodyStateInputError, parse_body_state


def main() -> int:
    payload = sys.stdin.buffer.read(65_537)
    try:
        state = parse_body_state(payload)
    except BodyStateInputError as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": str(exc)}, separators=(",", ":")))
        return 2
    sys.stdout.write(json.dumps({"ok": True, "state": state}, separators=(",", ":"), allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
