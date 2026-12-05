# Continuity Archive Core v0.1

## Status

Prototype implementation for synthetic records only. Local filesystem storage; no network transport, multi-writer coordination, production key custody, or real-person data ingestion is approved.

## Install

Python 3.12+ and the maintained `cryptography` package are required:

```powershell
python -m pip install "cryptography>=42,<47"
```

Set a 32-byte AES-256 key in the process environment. Generate a new random key using a trusted local password manager or operating-system secret store; encode the raw 32 bytes as base64 and set `HF_ARCHIVE_KEY_B64`. Never commit the key, put it in a manifest, or send it to logs. The prototype does not provide Windows DPAPI integration or key rotation. A plaintext key in a shell history or ordinary file is not acceptable for real records.

## Synthetic example

```powershell
$env:HF_ARCHIVE_KEY_B64 = "<base64-encoded 32-byte test key>"
python tools/continuity_archive.py --archive .\local-archive add --input .\fixtures\synthetic.txt --policy .\examples\consent-policy.json --request .\examples\consent-request.json --data-class user-created-notes --media-type text/plain
python tools/continuity_archive.py --archive .\local-archive verify
```

The archive engine rejects every action except `archive` and every destination except `local-continuity-archive`, even if a broader policy would otherwise allow the request. The included example policy is deliberately scoped to synthetic test data. Adapt only synthetic fixtures until security review and key custody are complete.

## Format and controls

- AES-256-GCM authenticated encryption via the `cryptography` package; no custom cryptography.
- Random 96-bit nonce per object; record ID is authenticated as associated data.
- SHA-256 plaintext and ciphertext digests support integrity diagnostics; GCM authentication detects ciphertext modification.
- Consent is checked before writing; invalid, absent, revoked, or mismatched consent fails closed.
- Object IDs are random UUIDs; object paths are derived from strict hexadecimal IDs.
- Writes use same-directory temporary files and atomic replacement; restore refuses to overwrite an existing destination.
- Maximum record size is 25 MiB.
- Manifest metadata remains plaintext and can reveal data class, media type, timestamps, and record count. Do not store identifying metadata.
- Single-writer only. Concurrent writers, crash-consistent multi-file transactions, secure deletion from backups, symlink/hardlink adversaries, and Windows ACL enforcement are not yet implemented.
- SHA-256 does not prove authorship, truth, or trusted time.

## Verification

```powershell
python -m unittest tests.test_policy_gate tests.test_continuity_archive -v
```

Passing these tests is prototype evidence only, not a security audit or production readiness approval.
