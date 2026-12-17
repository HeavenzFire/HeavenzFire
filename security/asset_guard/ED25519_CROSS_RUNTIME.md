# Ed25519 cross-runtime authorization protocol

**Status:** implemented reference integration; synthetic vectors only. Not a production deployment or external security certification.

## Signed bytes

Python authorization_payload(SignedAuthorization) and Node canonicalize(record) must produce identical UTF-8 bytes for the same record.

Protocol v1 rules:

- JSON object keys are sorted lexicographically.
- JSON has no insignificant whitespace and is UTF-8 encoded.
- Strings use JSON escaping; NaN and infinities are forbidden.
- Authorization timestamps are integral Unix seconds. Python integral floats are normalized to integers before serialization; fractional timestamps are rejected.
- The signed object includes both principal_id and key_id; the signature itself is excluded.
- The signature is Ed25519 over those exact bytes and is encoded as lowercase hex in the Python SignedAuthorization record.
- Trust registry validity windows use integral Unix milliseconds, matching the Node registry.

The shared deterministic vector lives in ed25519_cross_runtime_vector.json. The Python and Node suites independently reconstruct the same payload and signature using the same test-only seed. That seed is test material only and must never be used outside tests.

## Registry handoff

Ed25519TrustRegistry.exportPublicRegistry() returns the public-only trust snapshot. Pass that exact array to Ed25519PrincipalVerifier in Python, or serialize it as JSON and load it with from_json_file().

The Python verifier checks:

- Exact principal ID plus key ID binding.
- Ed25519 public-key type and signature validity.
- Explicit trust anchors; no trust-on-first-use.
- Duplicate principal/key references and duplicate public-key fingerprints.
- Revocation flag and validity window from the exported snapshot.
- Exact 64-byte signatures and byte-only messages.

The verifier is supplied directly as the trusted_verifier callback to CoordinatorStore.authorize, authorize_dual, or authorize_and_claim.

**Snapshot freshness is an operational requirement:** the Python verifier is an immutable in-memory view of the exported registry. After a key is revoked, rotated, or its trust metadata changes, the host must publish a fresh exportPublicRegistry() snapshot and reconstruct the Python verifier before accepting further authorizations. A stale Python snapshot does not receive revocation updates automatically. Do not claim cross-process immediate revocation until a supervised, atomic snapshot-refresh mechanism is deployed and tested.

## Safety boundaries

- No private key is imported, generated, or stored by the Python verifier.
- Python only loads public PEM keys from the explicit Node registry export.
- Verification errors return False; the coordinator's existing boundary denies or abstains without granting a lease.
- Payment execution remains disabled.
- All committed fixtures and tests use synthetic identities and data.
- This implementation does not establish key custody, hardware-backed signing, a live key-rotation operator workflow, multi-host consistency, or production readiness.

## Reproduce

The focused CI workflow installs the pinned dependency from requirements-security.txt and runs:

- tests.test_ed25519_cross_runtime
- security/asset_guard/ed25519_trust_registry.test.cjs
- The existing pediatric authorization, ledger, task coordinator, Rootkeeper, and evidence tests.
