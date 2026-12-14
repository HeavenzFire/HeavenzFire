# Room Objectives v1

The src.objectives ObjectiveEngine provides durable, room-scoped objectives with dependency DAGs, progress history, evidence records, and a hash-chained audit log.

## State model

- open: objective exists, with no progress report or evidence.
- in_progress: progress was reported or evidence was submitted.
- blocked: at least one dependency is not completed; this takes precedence over local evidence.
- completed: at least one evidence item has an accepted independent verification and every dependency is completed.

Completion is computed from stored facts. There is no API to set a completed flag. Manual progress is capped at 99%; only accepted evidence can produce 100%.

## Evidence protocol

1. Submit evidence with a lowercase SHA-256 digest of the artifact bytes, a kind, summary, and optional artifact URI.
2. A distinct reviewer verifies the artifact and supplies the digest they independently observed.
3. A digest mismatch forces a rejected verdict, even if the caller requested acceptance.
4. A verification decision is immutable. Submit a new evidence item for a corrected artifact or second attempt.

Every objective creation, progress report, evidence submission, and verification appends a SHA-256 chained audit event. verify_audit_chain() checks sequence, linkage, and event integrity. SQLite uses WAL, FULL synchronous mode, foreign keys, and a busy timeout.

## Example

    from src.objectives import ObjectiveEngine
    import hashlib

    with ObjectiveEngine("heavenzfire-objectives.sqlite3") as room:
        room.create("release-room", "build", "Build", "Produce the build", "builder")
        digest = hashlib.sha256(open("dist/package.zip", "rb").read()).hexdigest()
        evidence_id = room.submit_evidence(
            "release-room", "build", "builder", "build-artifact",
            digest, "Release package built"
        )
        # A separately authenticated reviewer must independently hash the artifact.
        room.verify_evidence(
            evidence_id, "reviewer", "accepted", "Re-hashed downloaded artifact",
            observed_sha256=digest
        )
        print(room.room_progress("release-room"))

## Verification

From the repository root:

    python -m unittest discover -s tests -p 'test_objectives_engine.py' -v
    python -m py_compile src/objectives/engine.py

## Security and scope boundaries

- The caller must authenticate created_by, submitters, and reviewers. The engine only enforces distinct actor identifiers; it does not prove two identifiers belong to different humans or trusted processes.
- A reviewer must actually retrieve and hash the artifact. The engine checks the claimed observed digest but cannot fetch or inspect artifact bytes.
- The audit chain is tamper-evident, not tamper-proof against an administrator who can rewrite the database and recompute every hash. Export or externally anchor the head hash for stronger non-repudiation.
- SQLite is a single-host persistence layer, not distributed consensus or multi-host coordination.
- Artifact URIs are references only. No network fetch, shell execution, or automatic tool dispatch occurs.
- Objective identifiers are scoped to each room; the same identifier may be reused in another room.
