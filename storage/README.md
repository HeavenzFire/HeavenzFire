# HeavenzFire Sovereign Storage (W5-8)

**Status: local prototype; not production-approved.** This branch adds a local encrypted object-store primitive and an authenticated backup/restore path. It does not deploy a service, configure cloud storage, or perform network synchronization.

## Implemented in this branch

- AES-256-GCM authenticated encryption using pinned `cryptography==46.0.3`.
- Vault-scoped HMAC-SHA256 content addresses. Raw plaintext hashes are not exposed in object paths; equality is visible inside a vault.
- Random 96-bit nonces per object and authenticated associated data binding ciphertext to its object ID.
- Atomic file replacement for writes.
- Verification on reads, deduplicated puts, object inventory, and explicit deletion.
- One-file encrypted backup and isolated restore into an empty destination. Restore authenticates the backup and every object before accepting it.
- Synthetic-fixture unit tests.

## Minimal use

```python
from pathlib import Path
from storage.sovereign_object_store import SovereignObjectStore

# Supply a securely provisioned 32-byte key. Do not hard-code or persist it here.
vault_key = obtain_key_from_an_approved_local_key_provider()
store = SovereignObjectStore(Path("./private-vault"), vault_key)

object_id = store.put(b"example bytes")
assert store.get(object_id) == b"example bytes"
store.backup("./vault-backup.hfb")
```

The key-provider function above is intentionally an integration boundary, not an implementation supplied by this prototype. The caller must provision and protect the key outside the vault and backup directories.

## Sync architecture decision

The existing Continuity Archive specification keeps network synchronization out of the first local-only prototype pending a separate threat model. This worker preserves that boundary. The intended future protocol is:

1. Pair devices through the separately owned identity/auth subsystem; authenticate and authorize every device.
2. Exchange a versioned, signed inventory of opaque object IDs and ciphertext lengths only. Do not send plaintext or keys.
3. Transfer missing ciphertext objects over mutually authenticated transport; verify object AEAD and HMAC address locally before accepting.
4. Represent mutable names/collections as signed append-only manifests with monotonically increasing revisions and parent revision IDs.
5. Never use last-write-wins for concurrent edits. Preserve both branches and require an explicit conflict resolution event.
6. Apply deletion tombstones with retention/backup-expiry state; do not claim immediate erasure from offline replicas.
7. Rate-limit, quota-limit, replay-protect, and audit sync. Do not enable peer discovery or inbound listeners by default.

Sync transport, device enrollment, signatures, conflict resolution, tombstones, quotas, and multi-device tests are **NOT IMPLEMENTED**. Do not enable network sync until the protocol has a reviewed threat model, identity integration, and adversarial tests.

## Key custody and security limits

- The 32-byte key is supplied by the caller and held in process memory only. No key generation, OS keystore integration, passphrase KDF, rotation, recovery, revocation, or secure erasure is implemented.
- Loss of the key makes objects and backups unrecoverable. A backup without a separately protected key is not a recovery plan.
- HMAC addressing prevents raw hash disclosure but reveals repeated-content equality within a vault. It is not an authorship or timestamp proof.
- Filesystem permissions, process isolation, malware resistance, crash consistency across devices, and side-channel resistance are deployment responsibilities and have not been certified.
- A local delete removes the active object path; it does not prove erasure from backups, snapshots, SSD remapping, or replicas.
- Use synthetic data only until an accountable owner, data steward, retention policy, threat model, key lifecycle, and independent security review are approved.

## Verification

From the repository root:

```bash
python -m pip install -r requirements-continuity.txt
python -m unittest storage.test_sovereign_object_store -v
```

No performance, durability, disaster-recovery objective, or production security claim is made by this prototype.
