# NIST ACVP known-answer testing status

The provider integration tests in `test_provider.py` are randomized end-to-end
primitive tests. They are **not** NIST ACVP known-answer tests and must not be
reported as KATs.

To complete KAT validation, obtain the official FIPS 203 ML-KEM and FIPS 204
ML-DSA ACVP vector sets from NIST's ACVP publication/test-vector distribution,
verify their published hashes, place them in a controlled test fixture
directory, and implement the corresponding deterministic key-generation,
encapsulation/decapsulation, signature-generation and verification vector
harnesses. The production API intentionally uses randomized key generation
and does not expose test-only RNG injection.

Required vector families:
- ML-KEM: keyGen and encapsulation/decapsulation, FIPS203 revision.
- ML-DSA: keyGen, sigGen and sigVer, FIPS204 revision.
- Negative cases: malformed lengths, altered ciphertext/signature, invalid
  context, corrupted private-key encoding, wrong password.

No vector files are checked into this branch yet. KAT status remains BLOCKED.
See https://pages.nist.gov/ACVP/ for the authoritative program and vector
distribution process.
