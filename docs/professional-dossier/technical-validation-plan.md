# Independent Technical Validation Plan

**Repository:** `HeavenzFire/HeavenzFire`  
**Evidence branch:** `ternary/gemini-wire`  
**Evidence HEAD:** `a9b83f7b11cfffcab9439b00de8dffebaeb9925a`  
**Status:** Plan; benchmark results not yet recorded.

## Objective

Convert the current implementation into independently reproducible evidence suitable for engineering hiring, funding diligence, and external technical review.

## Workstream A — source and build provenance

- Pin the repository, branch, and full commit SHA.
- Record runtime, operating system, and dependency versions.
- Run the documented provider-free test suite.
- Capture exact test totals: passed, failed, skipped, and cancelled.
- Record all workflow run IDs and job results for the same full SHA.
- Confirm no credential values appear in tracked files, logs, or artifacts.

## Workstream B — provider integration

Test local Muse/Gemma, Gemini, and GPT separately before combined execution.

For each provider, record:
- provider and model identifier;
- configuration present/absent without printing values;
- request status and error class;
- response presence and output hash;
- request latency and token usage where available;
- timeout and quota behavior.

Then submit a single bounded task to the model mesh in `superposition` mode and `collapse-consensus` mode. Preserve all provider failures and disagreements.

## Workstream C — independence and verification

- Confirm whether Muse is the local Gemma-backed persona or a distinct external service in the tested configuration.
- Require separate runtime records for each provider call.
- Have an independent reviewer inspect the source evidence and outputs.
- Distinguish model-generated assertions from verified source facts.
- Do not count static ledger entries as live agent messages or sign-offs.

## Workstream D — security

- Verify provider keys are server-side only.
- Verify no secret values are present in logs, error responses, browser bundles, or committed files.
- Verify authentication rejects missing and invalid bearer tokens.
- Verify loopback binding and remote-bind behavior.
- Verify strict-local-only mode denies external provider calls when enabled.
- Test bounded request size, timeout behavior, and controlled provider failure.
- Review redirects, allowlists, DNS behavior, and egress enforcement at actual network call sites.

## Workstream E — performance and resilience

Use a fixed, versioned fixture set and preregistered load profile. Record:
- requests per second and completed tasks per minute;
- p50, p95, and p99 end-to-end latency;
- per-provider latency and failure rates;
- maximum observed concurrency;
- token/request usage and quota errors;
- recovery time after one provider becomes unavailable;
- duplicate task and duplicate event handling;
- ledger replay and integrity verification outcomes.

Do not report percentile metrics from samples too small to support them. Compare against baselines under the same hardware, provider, model, prompt, and concurrency conditions.

## Workstream F — independent sign-off

A reviewer who did not author the implementation should:
1. reproduce the commands;
2. inspect the exact source revision;
3. inspect raw workflow and test artifacts;
4. challenge unsupported claims and failure handling;
5. record PASS, FAIL, or NOT TESTED for each criterion;
6. identify reviewer identity, date, and exact artifact hashes.

## Completion criteria

The integration is ready for a strong portfolio claim only after:
- the same exact revision is identified in all evidence;
- unit and integration test counts are recorded;
- all three configured model paths have successful individual tests;
- one combined three-provider run captures each output and provider status;
- failure injection demonstrates retained failures and bounded recovery;
- secret-handling and authorization checks pass;
- independent review is recorded.

A successful Gemini smoke test is useful evidence for the Gemini path. It does not independently prove all three providers, sixteen independent model instances, production availability, or system-wide security.
