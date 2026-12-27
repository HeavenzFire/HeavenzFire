# Benchmark package 2 — evidence packet integrity

**Purpose:** test whether a validation packet is complete, internally consistent, and tamper-evident. It does not establish scientific validity of the underlying model.

## Frozen packet fields
Repository, branch, commit SHA, run identifier, test command, exit code, defined/executed/pass/fail/skip counts, input/output artifact paths and SHA-256 hashes, tool/runtime versions, timestamps, reviewer, and limitations.

## Procedure
1. Generate a packet manifest from retained artifacts.
2. Recompute every artifact hash from a clean directory.
3. Reject missing files, hash mismatches, malformed commit IDs, and impossible test-count arithmetic.
4. Confirm each summary metric links to an artifact and method.
5. Repeat verification from a second clean checkout.
6. Preserve both successful and failed packets; never rewrite a failure as a pass.

## Acceptance
100% artifact hash agreement; zero missing required fields; zero arithmetic contradictions; all claims have evidence references; and the independent verifier reproduces the same packet digest.

## Current state
Protocol defined; no customer packet or production evidence ledger was executed in this session.
