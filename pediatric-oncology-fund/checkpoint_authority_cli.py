#!/usr/bin/env python3
"""Narrow JSON stdin/stdout bridge for the local SQLite checkpoint authority.

This process is intended to be launched by the Node verifier with an argument
array (never a shell). Keep the database path outside the repository and ledger
backup domain. The bridge does not accept SQL or arbitrary method names.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

from sqlite_nonce_store import NonceClaim, SQLiteCheckpointAuthority, SQLiteNonceStore


def serialize(checkpoint):
    return {
        "sequence": checkpoint.sequence,
        "anchorHash": checkpoint.anchor_hash,
        "previousAnchorHash": checkpoint.previous_anchor_hash,
        "repository": checkpoint.repository,
        "branch": checkpoint.branch,
        "commitSha": checkpoint.commit_sha,
        "keyId": checkpoint.key_id,
        "recordedAt": checkpoint.recorded_at.isoformat(),
    }


def main() -> int:
    if len(sys.argv) != 3:
        print("invalid_arguments", file=sys.stderr)
        return 2
    database = Path(sys.argv[1])
    operation = sys.argv[2]
    if not database.is_absolute():
        print("database_path_must_be_absolute", file=sys.stderr)
        return 2
    repository_root = Path(__file__).resolve().parents[1]
    resolved_database = database.resolve()
    if resolved_database == repository_root or repository_root in resolved_database.parents:
        print("database_must_be_outside_repository", file=sys.stderr)
        return 2
    try:
        authority = SQLiteCheckpointAuthority(resolved_database)
        if operation == "current":
            result = serialize(authority.current())
        elif operation == "advance":
            request = json.load(sys.stdin)
            if not isinstance(request, dict):
                raise ValueError("request_must_be_object")
            result = serialize(authority.advance(
                expected_sequence=request["expectedSequence"],
                expected_anchor_hash=request["expectedAnchorHash"],
                sequence=request["sequence"],
                anchor_hash=request["anchorHash"],
                repository=request["repository"],
                branch=request["branch"],
                commit_sha=request["commitSha"],
                key_id=request["keyId"],
                recorded_at=datetime.fromisoformat(request["recordedAt"]),
            ))
        elif operation == "consumeNonce":
            request = json.load(sys.stdin)
            if not isinstance(request, dict):
                raise ValueError("request_must_be_object")
            nonce_store = SQLiteNonceStore(resolved_database)
            nonce_store.consume_many(
                [NonceClaim(
                    nonce=request["nonce"],
                    scope_digest=request["scopeDigest"],
                    expires_at=datetime.fromisoformat(request["expiresAt"]),
                )],
                now=datetime.fromisoformat(request["now"]),
            )
            result = {"consumed": True}
        else:
            print("unsupported_operation", file=sys.stderr)
            return 2
        print(json.dumps(result, separators=(",", ":"), sort_keys=True))
        return 0
    except Exception as exc:
        # Avoid echoing request contents, paths, or arbitrary exception details.
        print(type(exc).__name__, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
