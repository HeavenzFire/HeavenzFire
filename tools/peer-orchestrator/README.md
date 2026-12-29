# Two-process peer orchestrator sandbox proof

Run with Python 3.10+ and cryptography installed:

    python tools/peer-orchestrator/peer_orchestrator.py
    python tools/peer-orchestrator/verify_proof.py
    python -m unittest -v tools/peer-orchestrator/test_peer_orchestrator.py

The harness launches two independent OS processes and uses loopback TCP only. A nonce-bound HMAC-SHA256 challenge/response authenticates the peer session; the coordinator sends a 5,000-Dot shard while processing its own 5,000-Dot shard. The peer is forcibly terminated after 450 acknowledgments. After the 500 ms lease window, the survivor reclaims all not-yet-committed peer IDs into a SQLite WAL ledger with a primary-key uniqueness constraint. Ed25519 signs the final proof; the private key is ephemeral and never written to disk.

Exactly-once applies to durable receipt commits. A task whose work completed but whose receipt was not committed may be executed again during recovery. This is a sandbox-local fault-injection result, not production deployment attestation. The raw ledger is retained in the execution sandbox and its SHA-256 digest is included in the signed proof.
