#!/usr/bin/env python3
"""Reject mutable container references for release builds."""
import re
import sys

DIGEST = re.compile(r"^.+@sha256:[0-9a-f]{64}$")


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: verify-image-reference.py IMAGE@sha256:DIGEST", file=sys.stderr)
        return 2
    ref = sys.argv[1].strip()
    if not DIGEST.fullmatch(ref):
        print("FAIL: release base image must be pinned to an immutable sha256 digest", file=sys.stderr)
        return 1
    print("PASS: base image reference is digest-pinned")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
