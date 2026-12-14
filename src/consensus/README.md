# Agent 13 — Multi-AI Consensus Protocol

Protocol: `HF-AGENT13/1.0`. Dependency-free Node.js module.

## Pipeline

1. `createProposal()` binds a task, proposer, immutable candidate revision/SHA-256, testable claims and evidence references.
2. `crossReferenceProposals()` compares proposals from distinct proposer identities. Candidate and claim divergence remains OPEN; no majority silently selects a winner.
3. `createReview()` binds a reviewer to the exact proposal manifest and candidate. It records reviewer, execution and isolation identities, independence attestation, per-claim verdicts, evidence, mandatory gates and counterexamples.
4. `crossReference()` preserves claim-level/overall disagreement and unresolved or reproduced counterexamples.
5. `evaluateConsensus()` applies ternary policy: `+1 ACCEPT`, `0 ABSTAIN`, `-1 REJECT`. Reproduced counterexamples and failed mandatory gates reject. Unknown gates, revision mismatch, unresolved disagreement or insufficient distinct reviewers abstain.
6. `createCoordinator().recordRound()` persists ACCEPT, ABSTAIN and REJECT outcomes with their full evidence and disagreement ledger. `authorizeCommit()` issues a coordinator-scoped capability only for an intact ACCEPT; `commit()` records the accepted consensus event. Neither action merges Git or deploys.

## Test

```sh
node --check src/consensus/index.cjs
node --test tests/consensus.test.cjs
```

## Security boundary

- `independenceAttested` and distinct IDs are structural assertions, not proof of independent AI models or isolated processes. The runtime must bind them to authenticated provider/model identities and separately controlled execution environments. Multiple prompts to one model do not count as independent AI reviewers.
- `createMemoryAuditStore()` is development/test-only. Production must inject a durable authenticated append-only adapter with atomic `appendIfHead(expectedHead, record)` across processes, backup/retention and externally anchored integrity.
- Hash chaining detects modification relative to a trusted head; it does not itself make storage immutable or prove signer identity. Production signing and key custody remain separate integration work.
- A coordinator commit is a consensus-ledger event, not a Git commit, merge, deployment or filesystem write. Human approval remains required for privileged or irreversible operations.
- Any new candidate revision invalidates prior reviews; re-run all checks against the new digest.
