# Continuity Archive and Human Reach & Impact Engines

**Version:** prototype v0.1  
**Status:** Implemented prototype; synthetic fixtures only; not approved for live records or public impact reporting.

## Scope

This release adds two importable Python modules:

- unified_field.continuity_archive.ContinuityArchive
- unified_field.impact_ledger.ImpactLedger

The prototype is local-only. It does not send records or impact events to a server.

## Install

From the repository root:

\`\`\`powershell
python -m pip install -r requirements-continuity.txt
\`\`\`

## Continuity Archive

The archive encrypts synthetic fixture bytes using AES-256-GCM. It records a SHA-256 digest of plaintext, authenticates metadata as AEAD associated data, and verifies by decrypting and recomputing the digest.

The key is a 32-byte secret supplied out-of-band through the HF_ARCHIVE_KEY_B64 environment variable. Never commit it, paste it into an issue, or write it to a log. A temporary session key can be generated in PowerShell:

\`\`\`powershell
$env:HF_ARCHIVE_KEY_B64 = python -c "import base64,secrets; print(base64.b64encode(secrets.token_bytes(32)).decode())"
\`\`\`

**Important:** this command creates an ephemeral key. If the session ends and the key is lost, the archive cannot be decrypted. A durable Windows DPAPI/Credential Manager key-provider is not included yet; do not use this prototype for valuable records.

Minimal synthetic-only example:

\`\`\`python
from pathlib import Path
from unified_field.continuity_archive import ContinuityArchive, load_key_from_environment

archive = ContinuityArchive(Path("build/synthetic-archive"), load_key_from_environment())
archive.add_record(
    b"synthetic fixture only",
    consent_policy=ContinuityArchive.synthetic_consent_policy(),
    consent_request=ContinuityArchive.synthetic_consent_request(),
    synthetic_fixture=True,
    media_type="text/plain",
)
print(archive.verify())
archive.backup(Path("build/synthetic-backup"))
\`\`\`

Restore into a new, empty destination:

\`\`\`python
from pathlib import Path
from unified_field.continuity_archive import ContinuityArchive, load_key_from_environment

restored, report = ContinuityArchive.restore(
    Path("build/synthetic-backup"),
    Path("build/synthetic-restore"),
    load_key_from_environment(),
)
assert report["ok"]
\`\`\`

The archive refuses non-synthetic records, missing or mismatched consent, overwriting an existing backup/restore destination, and backup of a source that fails verification.

## Human Reach & Impact Ledger

The ledger stores a keyed HMAC pseudonym instead of the raw subject/community reference. It reports distinct pseudonyms by event type. It requires explicit consent confirmation and a documented outcome/evidence reference for helped events.

Example:

\`\`\`python
from unified_field.impact_ledger import ImpactLedger

with ImpactLedger("build/synthetic-impact.sqlite3", b"replace-with-a-secret-key-at-least-32-bytes") as ledger:
    ledger.record(
        subject_ref="synthetic-person-001",
        event_type="reached",
        consent_confirmed=True,
        synthetic_fixture=True,
        community_ref="synthetic-community-001",
        occurred_at="2026-12-05T12:00:00+00:00",
    )
    print(ledger.report("2026-12"))
\`\`\`

The pseudonym key must be kept secret and stable for the reporting period if deduplication across events is required. Key rotation changes pseudonyms and therefore breaks cross-period deduplication. The prototype does not include key rotation/migration tooling.

## Verification

\`\`\`powershell
python -m unittest tests.test_continuity_archive tests.test_impact_ledger tests.test_policy_gate tests.test_task_ledger -v
\`\`\`

CI runs the suite on Windows and Ubuntu with Python 3.11, 3.12, and 3.13.

## Limitations and activation gates

- All accepted records/events in v0.1 must be explicitly marked synthetic. Live beneficiary tracking is intentionally disabled.
- The HMAC pseudonym is pseudonymous data, not anonymous data. Do not put names, email addresses, phone numbers, exact addresses, or other direct identifiers into reference fields.
- The caller's consent confirmation is an application-level gate, not identity proof or a tamper-proof consent record.
- The archive does not yet include a durable OS-backed key provider, key rotation, deletion propagation across backups, formal threat-model review, or independent cryptographic review.
- SHA-256 detects content changes relative to the authenticated manifest; it does not prove authorship, truth, or trusted time.
- The ledger's outcome/evidence fields are operator-entered references. The engine does not independently verify the underlying benefit.
- No real-world reach, beneficiary count, community outcome, cost saving, or operational deployment is claimed.
- Live use requires an accountable owner and data steward, approved privacy/retention policy, reviewed consent and lawful basis, durable key management, threat-model/security review, and explicit human authorization.
