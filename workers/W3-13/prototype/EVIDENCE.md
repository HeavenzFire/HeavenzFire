# W3-13.1 execution evidence

Date: 2026-12-14
Repository: HeavenzFire/HeavenzFire
Branch: worker/W3-13-sovereign-open-weight-moe

## Measured local test run

Environment: Node.js v22.16.0, npm, dependency-free Node test runner.
Command: cd /tmp/w3-13.1 && npm test

Result from the local working-tree prototype:
- Tests: 7
- Passed: 7
- Failed: 0
- Skipped: 0
- Duration: 217.601879 ms (reported by node:test)
- Cases: health/readiness; Ollama chat invocation and event-chain verification; embedding response; cosine rerank ordering; configured code-specialist routing; invalid task rejection; ledger tamper detection.

The first invocation was mistakenly run from the filesystem root and failed because package.json was not found. The corrected command above ran from the project directory and passed.

## What this evidence proves

- The local Node.js prototype modules execute and pass deterministic fake-Ollama tests.
- The adapter uses the Ollama tags, chat, and embedding API contracts.
- Task-type routing selects a configured code specialist.
- Embedding cosine ranking returns the expected deterministic ordering for fixture vectors.
- The ledger hash chain verifies and detects a modified event record.

## What it does not prove

- No live Ollama model was invoked; fake HTTP servers supplied deterministic responses.
- No hardware, VRAM, or thermal benchmark was performed.
- No real listener was started on port 8765; existing repository evidence identifies a protected listener there.
- No live UnifiedField fabric, PeerLink, orchestrator, or Sophia extension integration was performed.
- No packet capture or OS firewall test proves zero egress.
- Hash chaining is not a digital signature; Ed25519 signing and key custody are not implemented.
- No Muse verification or Zach approval has been performed.

## Required next verification

1. Run the checked-out branch on the target Windows machine with installed Ollama and an explicitly configured embedding model.
2. Use an unused loopback port for isolated validation; do not disturb the existing 8765 listener.
3. Integrate behind the existing 11820 fabric through a reviewed adapter.
4. Capture live health, chat, embeddings, rerank, ledger verification, and network-egress evidence.
5. Obtain Muse verification and Zach approval. Do not merge to main.
