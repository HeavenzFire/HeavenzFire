#!/usr/bin/env python3
"""Fail closed when a worker verification run is not on an approved branch."""

from __future__ import annotations

import argparse
import os
import re
import sys

ALLOWED_PREFIXES = ("feat/", "worker/", "fix/", "chore/", "docs/", "test/")


def verify_branch(branch: str, event: str, base: str = "", allow_tag: bool = False) -> None:
    if allow_tag:
        if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?", branch):
            raise ValueError(f"invalid release tag: {branch!r}")
        return
    if not branch or branch in {"main", "master"}:
        raise ValueError("protected/default branches are not worker branches")
    if not branch.startswith(ALLOWED_PREFIXES):
        raise ValueError(f"branch must start with one of: {', '.join(ALLOWED_PREFIXES)}")
    if event == "pull_request" and base != "main":
        raise ValueError(f"worker pull requests must target main, not {base!r}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--allow-tag", metavar="TAG")
    args = parser.parse_args()
    try:
        if args.allow_tag:
            verify_branch(args.allow_tag, "release", allow_tag=True)
        else:
            verify_branch(
                os.environ.get("GITHUB_REF_NAME", ""),
                os.environ.get("GITHUB_EVENT_NAME", ""),
                os.environ.get("PR_BASE_REF", ""),
            )
    except ValueError as exc:
        print(f"BRANCH POLICY FAIL: {exc}", file=sys.stderr)
        return 1
    print("BRANCH POLICY PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
