# Q14 Backup and Disaster Recovery — Operator Runbook

**Status:** Prototype; synthetic-data validation only. Not approved for production or emergency use.

## Scope and safety
- Run on a Zach-authorized desktop or IoT hub only.
- Keep backups local and offline; no network transport or telemetry is implemented.
- Never put passwords in command arguments, shell history, source files, manifests, or logs.
- Provide `HF_Q14_PASSWORD` through a protected process environment or secret manager. The prototype does not implement a key escrow or recovery service.
- Use a unique passphrase of at least 12 UTF-8 bytes. Loss of the passphrase means the encrypted backup cannot be recovered.
- Test only synthetic fixtures until ownership, retention, key recovery, access control, and security review gates are approved.

## Install
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[test]"
$env:HF_Q14_PASSWORD = Read-Host "Q14 test passphrase" -AsSecureString
```
PowerShell SecureString values cannot be assigned directly to this environment variable. For a disposable synthetic-data drill only, obtain the test passphrase through an approved local secret-injection method; do not convert or persist production secrets in shell history. On POSIX, use a protected environment injection mechanism rather than a literal command-line argument.

## Desktop drill
1. Create a synthetic source tree containing nested text and binary fixtures.
2. Run `hf-q14-backup create <source> <backup-file> --label desktop-drill`.
3. Run `hf-q14-backup verify <backup-file>`; require `valid: true`.
4. Restore to a new, empty staging destination: `hf-q14-backup restore <backup-file> <new-destination>`.
5. Compare fixture bytes and file counts. Record measured elapsed time and byte counts externally without recording secrets.
6. Confirm the original source remains unchanged.

## IoT hub drill
1. Stop or quiesce the application writing the selected test-data directory.
2. Create a synthetic hub profile and backup to removable local storage outside the source directory.
3. Verify the backup before disconnecting the removable storage.
4. Restore to a new isolated directory on the hub; do not overwrite the active configuration.
5. Compare files and hashes, then have the device owner decide whether any manual cutover is appropriate.

## Adversarial drills
- Wrong passphrase: verification must fail authentication.
- One-bit ciphertext modification: verification must fail authentication.
- Malformed magic/header: format validation must fail.
- Traversal path in authenticated archive: verification must reject it.
- Source symlink: backup creation must reject it.
- Existing restore destination: restore must refuse overwrite and preserve existing content.
- Interrupted write / disk full: verify the previous destination remains intact; inspect and remove only abandoned temporary files after operator review.
- Interrupted restore: target must not be published before complete staging; inspect and clean abandoned staging directories only after confirming no active restore process.

## Recovery objectives and limitations
RPO and RTO are **not established**. Measure them on the actual target hardware and representative data before proposing objectives. This prototype reads source files into memory and is intended for bounded test datasets, not large production archives. It does not provide incremental/deduplicated backups, scheduled jobs, key rotation, hardware-backed key storage, secure deletion, multi-volume recovery, or protection against an attacker who controls the running host. A backup on the same physical device is not disaster protection; maintain a separately stored offline copy under an approved custody process.

## Evidence packet
Record:
- Repository, branch, source commit, and tested commit.
- OS, hardware class (desktop or IoT hub), Python and cryptography versions.
- Synthetic fixture inventory and byte count.
- Backup creation result, encrypted size, ciphertext SHA-256, and verification result.
- Restore result, restored file count, byte count, and independent fixture comparison.
- Each adversarial drill result, including failures and not-run items.
- Operator, date/time with timezone, and unresolved limitations.

Do not claim independent verification until Muse or another independent reviewer has actually inspected the commit and reproduced the tests.
