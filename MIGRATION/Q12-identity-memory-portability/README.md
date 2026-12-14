# Q12 — Offline identity, memory & ledger portability

## Purpose
Move owner-approved identity, memory, and audit-ledger files between an authorized desktop and an authorized IoT hub without a cloud account, telemetry, or quota-backed service.

## Portable source layout
```text
portable-root/
  identity/
  memory/
  ledger/
```
Only files in those three folders are packaged. Symlinks are rejected. Do not include tokens, private keys, credentials, device caches, or unrelated application state. Never commit actual personal exports or passphrase files.

## Encryption and safety
- AES-256-GCM authenticated encryption with a random per-pack salt and nonce.
- Scrypt derives the encryption key from a passphrase (minimum 12 characters; use a high-entropy phrase).
- An encrypted manifest records each path, byte count, and SHA-256 digest; import checks all entries before restoring.
- Import refuses an existing destination, stages the restored files in a temporary sibling directory, then renames the stage into place.
- Ledger helpers create a canonical SHA-256 hash chain. This is tamper-evident, not a digital signature or proof of authorship.
- No network client or telemetry path is implemented. The encrypted pack can be transferred by owner-approved removable media.

## Install once, then operate offline
Python 3.10+ and the pinned `cryptography==46.0.4` dependency are required. Provision the wheel from a trusted local wheelhouse before going offline:

```powershell
python -m pip install --no-index --find-links .\wheelhouse -r MIGRATION\Q12-identity-memory-portability\requirements-q12.txt
```

Create a passphrase file outside the repository and restrict its Windows ACL. Do not put the passphrase in shell history or source control.

Run from the repository root:

```powershell
python -m MIGRATION.Q12-identity-memory-portability.identity_portability.pack export --source D:\HF-Portable --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python -m MIGRATION.Q12-identity-memory-portability.identity_portability.pack verify --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python -m MIGRATION.Q12-identity-memory-portability.identity_portability.pack import --pack E:\transfer\profile.hfq12 --destination D:\HF-Restore --passphrase-file C:\secure\q12-passphrase.txt
```

Because the directory name contains hyphens, the module invocation above is not a valid Python package import path. For this repository layout, invoke the script directly instead:

```powershell
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py export --source D:\HF-Portable --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py verify --pack E:\transfer\profile.hfq12 --passphrase-file C:\secure\q12-passphrase.txt
python MIGRATION\Q12-identity-memory-portability\identity_portability\pack.py import --pack E:\transfer\profile.hfq12 --destination D:\HF-Restore --passphrase-file C:\secure\q12-passphrase.txt
```

## Desktop ↔ IoT hub procedure
1. Confirm both devices are owner-controlled and obtain consent for the exact data export.
2. Stop source writers or take a consistent snapshot; stage only the three approved folders.
3. Export and verify the encrypted pack on the source. Record the pack SHA-256 in a local evidence log.
4. Transfer the encrypted pack and passphrase separately.
5. Verify on the destination, then import to a new, empty path. Never target the live profile.
6. Compare expected file counts and application-level identity/memory/ledger invariants before switching application paths.
7. Keep the source untouched until the owner confirms the destination works. Rollback by stopping destination writers and returning to the original source; no automatic deletion occurs.
8. Validate filesystem rename semantics and application integration on each actual device before production use.

## Tests
From the repository root, the folder name is not a Python package; use unittest discovery with an explicit top-level directory:

```powershell
python -m unittest discover -s MIGRATION\Q12-identity-memory-portability\tests -v
```

Coverage: encrypted round-trip and plaintext absence, wrong passphrase, ciphertext tampering, refusal to overwrite, symlink rejection, weak passphrase rejection, and ledger-chain tampering.

## Known limitations
- Hardware migration, device installation, ACL configuration, application-level import, power-loss behavior, and quota-free operation on target devices have not been tested.
- Scrypt parameters require review against target hardware and the owner's offline guessing threat model.
- No key rotation, multi-recipient key envelope, hardware key store, schema-aware memory merge, conflict resolution, or automatic application cutover.
- The archive is buffered in memory and limited to 512 MiB; larger stores require a streaming format.
