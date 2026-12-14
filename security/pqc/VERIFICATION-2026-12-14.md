# W6-3 post-quantum cryptography — verification evidence

Date: 2026-12-14  
Repository: \`HeavenzFire/HeavenzFire\`  
Branch: \`worker/W6-3-post-quantum-cryptography\`  
Scope: branch-only. No changes to \`main\`.

## Runtime actually used

- Windows 11 x64 host (ZDH)
- Node.js 24.22.1
- OpenSSL 3.5.9 (Node runtime)
- Python 3.12.3
- \`cryptography==48.0.1\` installed into an isolated branch worktree virtual environment

The test worktree was created detached at the branch commit under the local \`_worktrees/w6-3-pqc\` directory. The pre-existing checkout was left untouched; it had unrelated local modifications and remained on its existing backup branch.

## Measured test results

| Test group | Command / activity | Result |
|---|---|---:|
| Python concrete provider + hybrid + parser | \`python -m unittest -v test_provider.py test_hybrid.py test_envelope.py\` | **15/15 passed** |
| PeerLink transport + identity suite | \`node --test UnifiedField/PeerLink/peerlink.test.cjs\` | **25/25 passed** |
| Node syntax checks | hub, agent, TLS helper, identity helper, keygen | **5/5 passed** |
| ML-DSA keygen utility | Generate encrypted PKCS8 + public SPKI, reload both | **Passed** |
| ML-KEM-768 | Real encapsulation/decapsulation shared-secret equality | **Passed** |
| ML-DSA-65 | Real sign/verify; altered message and signature rejected | **Passed** |
| Hybrid KEM | X25519 + ML-KEM-768 derived matching session keys | **Passed** |
| Hybrid signatures | ML-DSA-65 + Ed25519; dual verification and tamper rejection | **Passed** |
| Envelope parser fuzz sample | 256 randomized byte strings; all rejected as malformed | **Passed** |
| PeerLink TLS handshake | Actual local TLS 1.3 handshake | **Passed** |
| Negotiated TLS group | \`X25519MLKEM768\` reported by the TLS socket | **Confirmed** |
| HTTPS peer registration | Actual ML-DSA-65 proof checked against pre-enrolled trust registry | **HTTP 200; session issued** |

The actual HTTPS registration test used an ephemeral test certificate and ephemeral ML-DSA keypair. The test private key and certificate were deleted after the test. No production identity keys were generated or installed.

## Implemented files

- \`security/pqc/provider.py\` — concrete ML-KEM-768, ML-DSA-65, X25519 and Ed25519 adapters.
- \`security/pqc/hybrid.py\` — transcript-bound hybrid KDF, dual-signature orchestration and bounded envelope codec.
- \`security/pqc/test_provider.py\`, \`test_hybrid.py\`, \`test_envelope.py\` — concrete and negative tests.
- \`security/pqc/requirements-pqc.txt\` — exact Python provider pin.
- \`security/pqc/ACVP-KAT.md\` — explicit KAT fixture and execution gap.
- \`UnifiedField/PeerLink/peerlink-pqc-tls.cjs\` — strict TLS group policy.
- \`UnifiedField/PeerLink/peerlink-pqc-identity.cjs\` — ML-DSA enrollment transcript and proof verification.
- \`UnifiedField/PeerLink/peerlink-pqc-keygen.cjs\` — encrypted ML-DSA identity key generation.
- \`UnifiedField/PeerLink/peerlink-hub.cjs\`, \`peerlink-agent.cjs\` — hybrid TLS and proof-of-possession integration.
- \`.github/workflows/w6-3-pqc-validation.yml\` — branch-specific validation workflow.

## Explicitly NOT verified / not claimed

1. **NIST ACVP KATs:** NOT RUN. Official ACVP vector fixtures are not yet present in this branch. The 15 Python tests are randomized real-provider tests, not KATs.
2. **Independent cryptographic audit:** not established by this work. Pinning a provider is not proof of an independent audit.
3. **FIPS validation:** no claim that ML-KEM or ML-DSA operations in this deployment are covered by an applicable FIPS 140 certificate.
4. **Production readiness:** not approved. Hardware custody, secure deployment provisioning, key rotation/revocation, offline recovery, cross-platform interoperability and external review remain open.
5. **GitHub Actions:** workflow added; a successful hosted Actions run was not observed in the available run query. The measured results above came from the local isolated worktree.

## Gate decision

Implementation and local integration tests pass. NIST KAT, independent review, operational key lifecycle and deployment acceptance remain mandatory gates. No PR merge or main-branch write was performed.
