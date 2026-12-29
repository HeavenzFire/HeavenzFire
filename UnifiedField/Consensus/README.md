# Deterministic Consensus Slice

This module implements deterministic proposal, vote, and quorum-receipt hashing.
It uses Node.js built-ins only; it requires no model weights, paid APIs, local
workstation access, network access, or third-party packages.

## Record contracts

- Proposal: \`proposal_id\`, \`parent_hash\`, \`proposer_brain\`,
  \`canonical_prompt_hash\`, \`temperature_milli: 0\`, \`seed\`, \`claims\`,
  \`evidence_hashes\`, \`created_utc\`, and computed \`proposal_hash\`.
- Vote: \`proposal_hash\`, \`voter_brain\`, \`verdict\`,
  \`claim_verdicts\`, \`evidence_hashes\`, \`tokens\`,
  \`inference_count: 1\`, and computed \`vote_hash\`.
- Receipt: \`proposal_hash\`, \`quorum_threshold\`, deterministic vote counts,
  decision, and computed \`receipt_hash\`.

All hashes are lowercase SHA-256 hex. Canonical JSON sorts object keys
recursively; arrays retain order. The engine rejects non-finite numbers,
undefined values, duplicate evidence hashes, mismatched proposal references,
unlisted vote evidence, duplicate voter identities, invalid token totals, and
votes that claim anything other than exactly one inference.

A vote is an inference-accounting record, not proof by itself that a provider
was called. A production inference adapter must create the vote only after a
successful provider response and preserve provider/model identity, request and
response hashes, measured token usage, and timestamps in a separately
verifiable invocation receipt. CI tests do not invoke a model and are never
counted as inference.

## Run

\`\`\`sh
node --test UnifiedField/Consensus/consensus-engine.test.cjs
\`\`\`
