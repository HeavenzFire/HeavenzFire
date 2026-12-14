# Q12 adversarial security review

## Review scope

Reviewed the Q12 v1 implementation and hardened the pack format, importer, path handling, ledger append path, and offline dependency verification. This is a code-level review with local tests, not an independent penetration test or formal cryptographic audit.

## Findings and changes

| Finding | Risk | Change |
|---|---|---|
| ZIP size cap only checked compressed archive bytes | Decompression bomb / memory exhaustion | Per-file, total expanded-size, file-count, manifest-size and compression-ratio limits plus bounded streaming reads; reject forged central-directory sizes and CRC/metadata inconsistencies |
| ZIP paths not Windows-safe | Traversal, ADS, reserved device names, case collisions | Strict POSIX-relative components; reject backslashes, absolute paths, .., reserved names, ADS, trailing dot/space, non-NFC and casefold collisions |
| Manifest JSON accepted duplicate keys and weak schemas | Parser ambiguity / manifest confusion | Strict duplicate-key JSON parser and exact entry schema/type/hash checks |
| ZIP metadata did not reject special members | Symlink/special-file extraction | Reject symlinks and non-regular members; extract only validated regular files |
| Export silently replaced existing pack | Accidental data loss | Exclusive O_CREAT\|O_EXCL output creation; existing file is preserved |
| Import used os.replace(stage, destination) after a pre-check | Race could replace an empty directory on POSIX | Exclusive destination mkdir; never replace an existing path; inode-guarded cleanup; .q12-incomplete marker during population |
| Ledger appends could race between writers | Duplicate sequence / broken hash chain | Exclusive sidecar lock, verify-before-append, flush and fsync |
| KDF baseline too low for fresh exports | Offline guessing cost | New v2 exports use scrypt N=32768 (r=8,p=1), about 32 MiB; passphrase minimum raised to 16 chars |
| Hardening could break existing Q12 archives | Migration lock-in | Read-only v1 import compatibility retained; v2 is the only new export format |
| Offline pip instructions could be mistaken for proof of offline installation | Supply-chain / network fallback ambiguity | Added isolated verifier using pip --no-index, --find-links, binary-only resolution and version readback |

## Residual risks / explicit non-claims

- A SHA-256 hash chain is not a signature. An attacker with write access to the entire ledger can rewrite the chain.
- Passphrase strength dominates offline resistance. A 16-character minimum is not an entropy guarantee.
- The scrypt cost is not benchmarked on the actual IoT hub. The 32 MiB working set may be unsuitable for constrained devices.
- Import destination is reserved exclusively, but directory population is not an atomic whole-tree swap. Consumers must refuse any destination containing .q12-incomplete.
- A process crash can leave an incomplete destination or stale ledger lock. Recovery is manual and documented; no destructive auto-recovery is attempted.
- Filesystem ACLs, symlink semantics, hard links, junctions/reparse points, power-loss durability, and races involving hostile same-user processes require platform-specific Windows and Linux testing.
- Export reads source data into memory and the format caps total size at 512 MiB. It is not appropriate for large stores.
- No key rotation, OS key-store integration, signed provenance, secure deletion, schema-aware memory merge, or rollback journal is implemented.
- Dependency installation is NOT PASS until a trusted wheelhouse containing cryptography 46.0.4 and all required dependencies is provided and the offline verifier succeeds.
- No physical desktop or IoT device was accessed during this work.

## Required gates before production

1. Muse independent code/security review.
2. Run tests on Windows 11 and the target IoT Linux/OS image.
3. Provision a trusted offline wheelhouse and record the wheel hashes; run the isolated offline installer.
4. Benchmark scrypt peak memory/time on target hardware.
5. Power-cut tests during export/import and stale-lock recovery drills.
6. Review passphrase storage/ACLs and define owner-controlled key rotation and signing strategy.
7. Zach approval before any merge or deployment.
