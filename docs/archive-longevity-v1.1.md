# Archive Longevity v1.1

This standard-library-only module builds canonical UTF-8 JSON archives with sorted keys and records, compact separators, duplicate-key rejection, explicit schema and format identifiers, and base64 payload encoding. Every record carries named SHA-256 and SHA-512 digests. Verification recomputes both hashes.

The manifest declares serialization, payload encoding, hash algorithms, schema version, and deterministic RNG contract. created_at is caller-supplied; no timestamp is invented. Identical inputs yield byte-identical output.

DeterministicRNG is an HMAC-SHA-256 counter stream intended only for deterministic replay and tests. It is NOT a cryptographic random generator and must never generate keys, nonces, salts, tokens, or secrets. Use operating-system cryptographic randomness or a reviewed cryptographic library for those purposes.

Schema 1.1.0 includes an explicit migration seam. A documented 1.0.0 adapter verifies each legacy SHA-256 digest before upgrading to the dual-hash representation. Unknown schemas, ambiguous paths, cycles, and digest mismatches fail closed.

Digests detect changes relative to the manifest. They do not prove authorship, truth, provenance, trusted time, or resist replacement of both data and manifest. Authenticity requires a separately reviewed signature and externally anchored trust/time mechanism.

No file format guarantees readability for a thousand years. Long-term custody still requires redundant copies, media refresh, independent restore drills, preserved specifications, algorithm agility, and periodic migration review. CI success is code-level evidence, not an independent security audit or a durability guarantee.

Run: python -m unittest discover -s tests -p "test_archive_longevity.py" -v

## Independent G8 review addendum

The independent review identified two migration-contract hazards: a v1.0 document could contain unrecognized top-level fields that the adapter silently discarded, and a no-op migration to schema 1.1.0 returned a document without validating it. The hardening patch rejects unknown v1.0 fields and validates the current schema even when no migration edge is traversed. These are regression-tested; CI results remain the acceptance authority.
