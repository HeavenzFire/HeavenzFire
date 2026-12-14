# Q12 — Hardened offline identity, memory & ledger portability

## Scope and invariants

Moves owner-approved files from `identity/`, `memory/`, and `ledger/` between authorized desktop and IoT hub systems. No network client, cloud account, telemetry, advertising, or quota-backed service is used.

- New exports use AES-256-GCM with random 128-bit salt and 96-bit nonce.
- Scrypt derives a 256-bit key with N=32768, r=8, p=1 (about 32 MiB working memory).
- Passphrases must be at least 16 characters. Prefer a unique high-entropy passphrase; do not reuse account passwords.
- SHA-256 file manifest is encrypted and verified before restore.
- Legacy v1 packs are read-only import-compatible; new exports use v2. Legacy v1 uses weaker KDF settings and should be re-exported after migration.
- Archives reject path traversal, Windows reserved names/ADS, non-normalized and case-colliding paths, symlinks/special files, duplicate entries, malformed/duplicate-key JSON, file/directory collisions, suspicious compression ratios, and size/count excesses.
- Export refuses to overwrite an existing pack. Import reserves a new destination with exclusive directory creation and refuses existing paths.
- During import the destination contains `.q12-incomplete`; applications/operators must not use it until the marker is removed by successful completion. A crash can leave an incomplete destination; inspect and manually remove it only after verifying it is the Q12-created incomplete folder.
- Ledger appends use an exclusive sidecar lock, fsync, and hash-chain validation. A crash can leave a stale `*.q12-lock`; verify the ledger and confirm no writer is active before manually removing a stale lock.
- Hash-chain integrity is tamper-evident, not a digital signature, non-repudiation, or protection against an attacker who can rewrite the entire ledger.

## Data layout

```
portable-root/
  identity/
  memory/
  ledger/
```

Only files under these directories are included. Exclude credentials, tokens, private keys, device caches, binaries, and unrelated runtime state. Never commit real profiles, memories, passphrase files, or exported packs.

## Offline dependency installation

Python 3.10+ and `cryptography==46.0.4` are required. Provision a trusted wheelhouse before going offline, including all dependencies:

```
python -m pip download --only-binary=:all: --dest wheelhouse -r MIGRATION\Q12-identity-memory-portability\requirements-q12.txt
```

Then verify a completely offline install into an isolated temporary target (the verifier forces pip `--no-index`; it does not fall back to internet):

```
python MIGRATION\Q12-identity-memory-portability\verify_offline_install.py --wheelhouse wheelhouse
```

If the wheelhouse is absent or incomplete, the verifier exits nonzero and reports BLOCKED/FAIL. It must not be described as an offline-install pass. Restrict ACLs on the wheelhouse and passphrase file.

## Commands

Create a passphrase file outside the repository and restrict its OS permissions. Do not place the passphrase in shell history or command-line arguments.

From the repository root:

```
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py export --source D:\HF-Portable --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py verify --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py import --pack E:\transfer\profile.hfq12 --destination D:\HF-Restore --passphrase-file C:\secure\q12-passphrase.txt
```

The Python script requires `cryptography` to be importable in the selected environment. Do not pass the passphrase itself on the command line.

## Tests

From the repository root:

```
python -m unittest discover -s MIGRATION\Q12-identity-memory-portability\tests -v
```

Adversarial coverage includes encrypted round-trip, legacy v1 compatibility, wrong passphrase, ciphertext modification, export overwrite refusal, import existing-path refusal and destination-creation race, ZIP slip/Windows path cases, path fuzz cases, duplicate JSON keys, archive/manifest mismatch, casefold and file-directory collisions, oversized uncompressed content, compression bombs, forged ZIP central-directory size metadata, source symlinks, ledger tampering, non-finite JSON, concurrent ledger lock refusal, and random malformed archive payloads.

## Desktop ↔ IoT hub migration procedure

1. Confirm both devices are owner-controlled and obtain consent for the exact export.
2. Stop source writers or take a consistent filesystem snapshot. Stage only the three approved directories.
3. Export and verify the encrypted pack on the source; record the pack SHA-256 in a local evidence log.
4. Transfer the encrypted pack and passphrase independently.
5. Verify on the destination, then import to a new empty path.
6. Do not point applications at the destination while `.q12-incomplete` exists. Verify all categories and application-level identity/memory/ledger invariants before switching.
7. Keep the source untouched until the owner confirms destination operation. Roll back by stopping destination writers and returning to the untouched source. No automatic source deletion occurs.
8. Validate filesystem semantics, permissions, power-loss behavior, app integration, and low-memory performance on each actual desktop/hub before production.

## Known limitations / residual risks

- Offline wheel installation is only verified when the real trusted wheelhouse is supplied. This checkout's current test environment had no local wheelhouse, so that gate is BLOCKED.
- Hardware migration, Windows ACL behavior, physical IoT hub installation, power-loss recovery, and application-level schema integration have not been run.
- Scrypt's 32 MiB cost is a portability baseline, not a calibrated defense against every offline guessing budget. Low-memory devices may need a different profile and interoperability version.
- Export/import buffers up to 512 MiB in memory; each file is capped at 128 MiB and file count at 10,000. Large stores need a streaming container format.
- Destination reservation prevents overwriting an existing path but does not provide an atomic whole-directory cutover. The `.q12-incomplete` marker is the fail-closed signal.
- No key rotation, multi-recipient envelope, hardware-backed key store, automatic app shutdown/switch-over, or conflict-aware memory merge is implemented.
- Ledger locking is a local exclusive lock-file convention; stale locks require operator recovery. The ledger is not signed.
