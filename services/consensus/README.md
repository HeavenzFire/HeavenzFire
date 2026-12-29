# Deterministic consensus v1

A deterministic, hash-bound proposal/vote/tally/receipt library. This module does not invoke model providers: callers supply independent, named-brain vote results and their measured token/inference counters. One accepted vote is exactly one named inference (inference_count: 1); this is an accounting contract, not proof that an external model actually ran.

## Pipeline

1. Canonicalize the prompt outside the module and supply its SHA-256 as canonical_prompt_hash. Temperature must be exactly 0 milli; the non-negative integer seed is part of the proposal hash.
2. Create a proposal with a unique proposer brain, claims (each with claim_id, text, and critical), evidence hashes, UTC creation time, and parent hash. Proposal hashing uses recursively sorted JSON object keys and SHA-256.
3. Collect one vote per distinct voter brain. The proposer cannot vote on its own proposal. Votes bind to both proposal hash and canonical prompt hash, cover the exact claim-ID set, cite only evidence in the proposal manifest, and carry non-negative token count plus inference_count: 1.
4. Tally votes in lexicographic voter-brain order. Quorum is the number of valid independent votes. A COMMITTED receipt requires quorum, aggregate AGREE count at least the threshold, AGREE as the deterministic overall resolution, and no REJECT on any critical claim. Otherwise status is QUARANTINED.
5. Claim-level and overall ties resolve to the verdict cast by the lexicographically first voter brain among the tied verdicts. Receipt hash covers the proposal hash, threshold, complete tally, previous receipt hash, optional VORTEX receipt hash, and status.

## API

createProposal(input), verifyProposal(proposal), createVote(proposal,input), verifyVote(proposal,vote), createDissent(proposal,input), tally(proposal,votes,{quorum_threshold}), createReceipt(proposal,votes,options), verifyReceipt(receipt), and verifyConsensus(proposal,votes,receipt,options).

Errors expose stable error.code values. Hashes are lowercase 64-character SHA-256 hex. Evidence arrays are unique and sorted in emitted records. UTC timestamps must be ISO-8601 Zulu timestamps.

## Tests

Run with Node.js 22 or compatible:

    node --test services/consensus/consensus.test.cjs

AT-C1 through AT-C8 cover agreement, critical disagreement quarantine, tampering, replay, prompt drift, quorum loss, deterministic tie-breaking, and named inference accounting. Additional tests cover dissent and evidence-manifest drift.

## Security and evidence boundary

SHA-256 provides integrity, not identity authentication or non-repudiation. The module does not sign votes, establish that brain names correspond to authenticated principals, prove independent model execution, or persist consensus state. A production caller must authenticate voter identities, enforce one-vote-per-brain durably, retain inference/provider receipts, and store receipt chains with transactional uniqueness. Do not count inference_count as live inference until a trusted runner supplies corresponding provider execution evidence.
