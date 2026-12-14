# Continuity Archive Core — implementation notes

> **Status: implemented prototype / CI-tested / not approved for real personal records or production use.**

This implementation adds a local encrypted record store and a separate impact counter. It is intentionally narrow: it does not expose a network API, run background workers, synchronize to cloud storage, or make emergency-response decisions.

## Components

- tools/policy_gate.py: existing fail-closed exact-scope consent evaluator.
- tools/continuity_archive.py: AES-256-GCM record encryption, authenticated reads, ciphertext SHA-256 checks, verified backup copy, and explicit single-record deletion.
- tools/impact_ledger.py: SQLite monthly unique counts for reached, engaged, helped, and verified outcomes. It stores keyed HMAC tokens, not raw subject references.
- tests/test_continuity_impact.py: synthetic fixtures for consent denial, encryption round-trip, wrong-key rejection, tamper detection, path traversal rejection, backup verification, deletion confirmation, duplicate counting, and pseudonymization.
- .github/workflows/continuity-archive.yml: Python 3.12 and 3.13 CI on both Ubuntu and Windows.

## Local setup

Use Python 3.12 or 3.13. Install the pinned archive dependency:

    py -m pip install -r requirements-continuity.txt
    py -m unittest -v tests.test_continuity_impact
    py -m unittest -v tests.test_policy_gate

Generate a fresh archive key and keep it outside the repository and archive directory:

    py -c "from tools.continuity_archive import generate_key; print(generate_key())"

Set the key only in the current process environment; do not paste it into source, chat, logs, tickets, or manifests:

    $env:HF_ARCHIVE_KEY_B64 = "<store-your-generated-key-in-an-approved-secret-store>"

The placeholder above is documentation only. A production deployment must choose and review an OS-backed secret store and a tested key backup/rotation/recovery procedure. Losing the key makes encrypted records unrecoverable. Do not put the key in a .env file committed to source control.

## API example (synthetic fixture only)

    from pathlib import Path
    from tools.continuity_archive import decode_key, store_record, read_record, verify_archive

    key = decode_key()
    policy = {
        "schema_version": "1.0",
        "grants": [{
            "id": "fixture-grant-01",
            "subject": "fixture-owner",
            "action": "archive",
            "data_classes": ["synthetic-fixture"],
            "destination": "local-archive",
            "purpose": "continuity-test",
            "status": "active",
        }],
    }
    request = {
        "subject": "fixture-owner",
        "action": "archive",
        "data_classes": ["synthetic-fixture"],
        "destination": "local-archive",
        "purpose": "continuity-test",
    }
    archive = Path("archive-fixture")
    result = store_record(archive, policy, request, b"SYNTHETIC DATA ONLY", key)
    assert read_record(archive, result["record_id"], key) == b"SYNTHETIC DATA ONLY"
    assert verify_archive(archive, key)["records_failed"] == 0

## Impact ledger semantics

Call initialize(database) once before recording. Supply a stable, random, non-identifying subject reference and a separate secret of at least 32 bytes. Do not supply names, email addresses, phone numbers, account IDs, or other direct identifiers. The secret must be stored separately from the SQLite database.

- reached: a person actually encountered a defined project resource or service.
- engaged: a person actively used or interacted with it.
- helped: a person received a documented, useful benefit.
- verified_outcome: a benefit or outcome passed a stated evidence check.

Each category counts a subject at most once per UTC month. These are distinct event categories, not additive totals. The same person may appear in more than one category. Do not add category counts together to claim unique total reach. Counts only represent events that were deliberately recorded; they are not inferred from impressions or repository traffic.

HMAC pseudonyms reduce exposure in the database but are still linkable personal data within the same secret/key domain. They are not anonymous. Protect the database and secret, define a retention schedule, and document who is authorized to record events.

## Safety and production gates

- Use synthetic fixtures only until a named human data owner and steward, privacy notice, consent/withdrawal process, threat model, retention schedule, incident process, and deletion/backup policy are approved.
- AES-GCM provides confidentiality and integrity for each encrypted record. SHA-256 detects ciphertext changes when the envelope is trusted; neither proves authorship or truth.
- The archive key is supplied externally and is never stored by this module. Key generation is not key custody. A lost key means data loss; a compromised key means confidentiality loss.
- On Windows, file permissions inherit the parent directory ACL. The prototype does not configure or audit Windows ACLs. Secure the archive directory using a reviewed OS-backed access-control process before any real data.
- A verified backup is a copy whose encrypted records passed authentication using the supplied key. It does not establish off-site durability, disaster recovery readiness, or backup independence.
- Deleting a record removes it only from the selected archive directory. It does not erase copies in backups, snapshots, synced folders, or filesystem recovery areas. A complete deletion workflow and retention policy remain unimplemented.
- Consent is checked at write time. This prototype does not yet maintain a tamper-resistant consent history or automatically propagate revocation to existing records/backups.
- No network transfer, multi-user access control, service authentication, secure key vault, audit-log signing, user interface, or production operations are implemented.

## Verification evidence

The GitHub Actions workflow runs the new tests and the existing consent-policy tests on Python 3.12 and 3.13 on Ubuntu and Windows. The Windows matrix caught an SQLite handle-lifecycle defect: Python's SQLite connection context manager commits or rolls back but does not close the handle. The ledger now closes each connection explicitly in a finally block, and CI reruns this fix. Refer to the linked run in the pull request for the exact commit and job results. CI success is code-level evidence only; it is not a security audit, field trial, legal review, or operational approval.
