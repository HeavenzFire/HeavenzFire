# Q17 — Signed update channel (simulation-first)

**Scope:** common verification and rollback primitives for desktop, IoT, and
browser-extension release artifacts. This module is offline-first and performs
no network fetch, privilege escalation, service restart, device command, or
package execution.

## Trust and release flow

1. Build a platform artifact in a reproducible, isolated pipeline.
2. Produce the exact manifest schema implemented in `channel.py`.
3. Sign canonical JSON bytes with Ed25519. Keep private signing keys offline or
   in a dedicated signing service; never commit keys to this repository.
4. Distribute the manifest, detached Base64 signature, key ID, and opaque
   artifact through any transport.
5. The receiver pins trusted raw 32-byte Ed25519 public keys and calls
   `verify_release`. Signature, product, target, channel, size, and SHA-256
   must all match before staging.
6. Stage the verified opaque bytes. Platform-specific installers must validate
   their own package format and permissions, then perform health checks.
7. Call `activate` only after a successful platform-specific health check.
   `rollback` atomically restores the previous release pointer.

Targets are explicitly scoped to `desktop`, `iot`, and `extension`; a
signature for one target cannot be replayed as another. Positive monotonic
sequence numbers support anti-downgrade policy at the deployment controller:
persist the highest accepted sequence per product/target/channel and reject
lower values before staging. The small reference store intentionally does not
pretend to provide fleet-wide sequence coordination.

## Key rotation

Ship a new public key through an already-trusted signed policy update, overlap
old and new keys for a bounded migration window, record key IDs in audit
records, then revoke the old key. Recovery keys must be held separately.
Never accept a key supplied only by the same untrusted update being verified.

## Adapter boundary

- **Desktop:** adapter quiesces the app, verifies platform package signature,
  installs to a versioned directory, health-checks, then activates.
- **IoT:** stage on a non-active slot; require device identity, maintenance
  window, watchdog/health confirmation, and safe rollback before activation.
- **Extension:** verify extension package identity and browser-specific
  signing/publishing requirements; use browser-managed update mechanisms.
  Do not bypass store review, browser policy, or user consent.

No adapter is implemented here; no real device, desktop, or browser extension
was updated. Tests use synthetic bytes and ephemeral test keys only.

## Run tests

```sh
python -m pip install cryptography
python -m unittest discover -s updates/signed_channel -p 'test_*.py' -v
```

## Evidence naming

- `Q17-signed-update-channel-test-results.txt`
- `Q17-signed-update-channel-manifest-example.json`
- `Q17-signed-update-channel-verification.md`

Do not include private keys, device identifiers, credentials, or real release
artifacts in evidence. This is a reference implementation, not a production
signing service or a claim of production readiness.
