"""Command-line interface. Supply secrets only through HF_Q14_PASSWORD."""
from __future__ import annotations

import argparse
import json
import os
import sys

from .core import BackupError, create_backup, inspect_backup, restore_backup


def main() -> int:
    parser = argparse.ArgumentParser(prog="hf-q14-backup")
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create", help="create encrypted backup")
    create.add_argument("source")
    create.add_argument("backup")
    create.add_argument("--label", default="local-device")
    verify = sub.add_parser("verify", help="authenticate and verify backup")
    verify.add_argument("backup")
    restore = sub.add_parser("restore", help="restore to a new isolated directory")
    restore.add_argument("backup")
    restore.add_argument("destination")
    args = parser.parse_args()
    password = os.environ.get("HF_Q14_PASSWORD")
    if not password:
        parser.error("HF_Q14_PASSWORD must be set in the process environment")
    try:
        if args.command == "create":
            result = create_backup(args.source, args.backup, password, source_label=args.label)
        elif args.command == "verify":
            result = inspect_backup(args.backup, password)
        else:
            result = restore_backup(args.backup, args.destination, password)
        print(json.dumps(result, sort_keys=True))
        return 0
    except (BackupError, OSError, ValueError) as exc:
        print(f"q14: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
