# HeavenzFire Inference-Gated Agent Swarm (1,000 → 10,000)

Status: architecture contract / implementation not yet complete.
Branch: `feat/inference-gated-agent-swarm-1000-10000-20261228`
Base commit: `b4b42f59460083bdfb6a0c04a64947d28cd3c938`

## Non-negotiable admission rule

**No inference engine, no agent. No successful inference proof, no active agent.**

A process, registry row, worker ID, role label, queue entry, browser worker, or heartbeat is not an intelligent agent and must never be counted as one. The system must distinguish:

- **registered**: identity and capabilities recorded;
- **provisioned**: an inference route and cognitive configuration are bound;
- **inference-verified**: the bound engine completed a fresh challenge/response probe;
- **ready**: inference-verified plus required context, policy, memory, and tool boundaries validated;
- **active**: currently holding a valid fenced work lease and able to infer;
- **degraded / unavailable**: engine probe failed, timed out, or became unreachable;
- **retired**: no longer eligible for work.

Only `ready` agents may receive work. A failed or unknown engine state is an abstention, never a pass. A worker that loses its engine must stop claiming new work and its active lease must expire or be cooperatively released. Never synthesize success from a missing response.

## What makes an agent an agent

Every logical agent identity must bind all of the following before admission:

1. Stable agent ID and versioned specialist role/persona.
2. Explicit inference provider, model ID, endpoint class (local/self-hosted or remote), and route policy.
3. A successful inference challenge against that exact provider/model route. A configuration flag or provider credential is not proof.
4. A bounded system prompt that contains the role's objective, constraints, evidence rules, and output contract.
5. A declared context-window/token budget and deterministic truncation policy.
6. A declared memory mode and namespace. Memory is not assumed to exist; unsupported memory is reported as absent.
7. An allowlisted capability set. No implicit shell, filesystem, browser, GitHub write, credential, payment, publication, outreach, or destructive authority.
8. A health/lease contract, timeout, cancellation behavior, and failure state.
9. Evidence provenance: engine probe timestamp, provider/model identity, configuration digest, probe result digest, and software revision. Never store provider secrets in evidence.

The role prompt and policy are part of the agent's cognitive configuration. A worker process without these bindings is infrastructure, not an agent.

## Inference readiness protocol

Implement a provider adapter contract with:

- `describe()`: returns non-secret provider/model identity and supported capabilities;
- `probe({ challenge, timeoutMs, signal })`: performs a real minimal inference and returns the exact challenge response plus provider/model metadata;
- `infer({ system, messages, maxOutputTokens, timeoutMs, signal })`: performs bounded inference;
- `health()`: returns healthy/degraded/down/unknown with timestamp and reason;
- `close()`: releases adapter resources.

Readiness is route-specific. A successful probe for model A does not verify model B, and a successful probe yesterday does not establish current availability. Probe once per unique provider/model/configuration digest per admission window; refresh on expiry, adapter restart, route change, repeated inference failure, or explicit operator request.

The probe must be a real inference call, not `/health`, `/models`, a credential-presence check, a synthetic response, or a test double. Test doubles are allowed only in unit tests and must be labelled as such. Probe output must match a random per-run challenge exactly; empty, malformed, or mismatched output fails closed.

Remote inference probes and work may incur provider charges. Default policy is **no remote probe, no remote dispatch, and no spend without explicit operator budget authorization**. Local/self-hosted inference is preferred. Never run a paid probe as a side effect of a read-only status request.

## Scale semantics

The 1,000 and 10,000 targets refer to **logical, inference-bound agent identities**, not simultaneous model calls and not a claim of 10,000 independent machines.

- Separate logical population from active inference concurrency.
- Keep inference concurrency bounded by measured provider slots, local memory, CPU, queue depth, and explicit provider budgets.
- Use a bounded durable queue, idempotent task IDs, worker leases, fencing generations, and per-agent capability checks.
- Do not allocate 10,000 local processes or assume 10,000 model sessions are affordable or available.
- Do not count an agent toward the ready population until its exact engine route has passed inference verification.
- Report registered, provisioned, inference-verified, ready, active, degraded, failed, and retired counts separately. Never collapse them into one “agent count.”

The existing API swarm has 16 specialist prompt templates and a maximum of 16 dispatched workers. The existing MV3 online fleet's 10,000 figure is a logical registry target; its own documentation says registry/heartbeat soak does not prove independent inference-capable minds. Neither is evidence that the requested 1,000/10,000 inference-ready population already exists.

## Required admission sequence

1. Validate identity, role version, policy digest, provider/model route, budgets, and capability allowlist.
2. Confirm resource reservation and provider concurrency/budget availability.
3. Perform or validate a fresh, route-specific real inference challenge.
4. Validate the returned provider/model metadata and exact challenge response.
5. Bind the cognitive configuration digest to the agent identity and append the readiness evidence.
6. Mark the agent ready only after all gates pass.
7. Issue a fenced lease only to ready agents.
8. Re-check engine health on lease renewal and before accepting completion.
9. On timeout, mismatch, provider failure, budget exhaustion, or unknown state: abstain, release/revoke admission, record the reason, and do not count the agent as ready.

No preflight result may be reused across a changed provider, model, endpoint, role prompt, policy, or configuration digest.

## Rollout gates

| Stage | Target | Required proof before advancing |
|---|---:|---|
| A | 16 | Real inference probes for every distinct configured route; role/config binding; no-dispatch-on-failed-probe tests |
| B | 64 | Bounded queue, lease fencing, duplicate prevention, provider/model health refresh |
| C | 256 | Multi-process coordination, durable state, resource and budget governors |
| D | 1,000 | Representative inference soak, failure injection, measured cost/throughput/latency, independent evidence review |
| E | 10,000 | Distributed durable coordinator, shard ownership/rebalancing, 24-hour inference-backed soak, restart/partition recovery, resource and budget proof |

A registration-only, heartbeat-only, synthetic-delay, or mock-provider run cannot pass an inference-readiness gate.

## Mandatory test matrix

- Missing adapter / missing model / invalid route → zero ready agents and zero dispatches.
- Probe timeout, provider 429/5xx, empty output, malformed output, challenge mismatch → zero dispatches for the affected route.
- Model or role/config digest changes → prior readiness invalidated.
- A provider credential being present while inference is unavailable → not ready.
- A passing probe followed by an inference failure → agent degraded; no false completion.
- Expired lease or stale fencing generation → completion rejected.
- Budget absent/exhausted → remote inference denied before network dispatch.
- Capacity unavailable or telemetry unknown → admission abstains.
- Test doubles → explicitly marked fixture evidence, never production readiness evidence.
- Restart, duplicate registration, queue overflow, shard skew, and network partition → no duplicate active lease and no phantom ready count.

## Current verified baseline and next implementation increment

At base commit `b4b42f59460083bdfb6a0c04a64947d28cd3c938`:

- `services/heavenzfire-api/agent-swarm.cjs` defines 16 specialist prompts and requires a dispatch function, but has no mandatory real-inference preflight hook.
- `services/heavenzfire-api/server.cjs` dispatches through provider adapters and reports per-agent success/failure; provider credential presence and model listing are not proof of live inference.
- `shared/runtime/capacity-governor.cjs` provides process-local admission reservations; it is not a distributed capacity coordinator.
- `UnifiedField/BrowserBridgeMV3` documents a 10,000 logical online registry target and explicitly disclaims proof of independent remote inference-capable agents.
- The current API test suite uses mocked provider responses for route tests; those are fixture tests, not live engine verification.

Next code increment: add a mandatory `preflight` contract to `createAgentSwarm`; resolve all selected agents' unique provider/model routes; require a successful challenge/response for each route before the first specialist dispatch; persist readiness evidence with the run report; and add tests proving zero dispatches on any preflight failure. Keep external preflight disabled unless an explicit budget authorization is supplied. Then build the bounded durable inference worker pool and distributed lease coordinator before raising logical population limits.

## Evidence discipline

Every release report must include repository, branch, exact HEAD SHA, provider/model route identifiers (never secrets), readiness counts, dispatch counts, failed/abstained counts, test pass/fail/skip/not-run counts, CI run/job/step evidence, resource measurements, and whether inference was live or mocked. Unknown is not pass. A target is not a measured result.
