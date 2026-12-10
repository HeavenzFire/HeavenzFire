# Capability Independence Layer (CIL) v0.3

## Goal
Build a user-controlled capability layer that reduces dependence on subscription-bound services through local-first models, open formats, replaceable adapters, and auditable workflows. This is an independent implementation strategy—not a way to defeat another provider's authentication, paywall, rate limits, or access controls.

## Delivered primitives
- **Permissioned tool registry:** unknown tools and missing grants fail closed.
- **Deterministic model router:** selects the least-cost available backend that satisfies requested capabilities. Routing is local-only by default (`prefer_local=True`). Setting `prefer_local=False` explicitly includes remote candidates; selection then uses cost followed by backend name, without a local preference. Unavailable endpoints are never treated as live, and there is no implicit paid fallback.
- **Bounded text ingestion:** normalizes bounded UTF-8 text and creates a SHA-256 content identity. PDF/OCR/browser adapters remain separate follow-on integrations.
- **Tamper-evident evidence ledger:** append-only JSONL records with a deterministic SHA-256 hash chain and verification.
- **Measured loopback runtime discovery:** probes only explicitly supplied HTTP loopback endpoints, caps time and response size, rejects redirects, and discovers model IDs only from live Ollama or llama.cpp inventories. It does not read credentials, follow external redirects, or contact cloud providers.
- **Composed worker authorization gate:** combines the existing autonomy ternary policy with CIL tool grants. A worker dispatch is approved only if both gates approve; unknown capabilities, missing tools, and incomplete grant sets fail closed. This is a decision function, not an executor.

## Runtime adapter

    from capability_independence.runtime import RuntimeEndpoint, discover_local_backends, runtime_snapshot
    services = runtime_snapshot([
        RuntimeEndpoint("inference-fabric", "http://127.0.0.1:11820/health"),
        RuntimeEndpoint("orchestrator", "http://127.0.0.1:18797/health"),
    ])
    backends = discover_local_backends()

Availability is measured at probe time. A configured URL, historical success, or worker registry entry is not proof of current availability. The adapter is read-only; it does not start processes or enqueue tasks.

## Worker authorization

    from capability_independence import evaluate_dispatch

    decision = evaluate_dispatch(request, policy, tool_registry, "document-reader", grants)

The underlying autonomy policy remains authoritative for action allowlists, budgets, reversibility, idempotency, input digests, and external consequences. CIL adds a second explicit tool-grant check. Neither gate is an OS security boundary: enforce filesystem, process, network, and memory limits outside Python. No code is executed by evaluate_dispatch.

## Evidence boundaries
The runtime adapter reports endpoint reachability and advertised model IDs, not semantic model quality, sustained availability, or successful task execution. A separate bounded inference smoke test and independent output validation are required before promoting a backend or worker. No physical hardware or quantum advantage is implied by these software components.

## Verification

    python -m unittest tests.test_capability_independence tests.test_capability_runtime tests.test_capability_worker_gate -v

All code uses the Python standard library. Tests cover grants, deterministic routing, no implicit cloud fallback, ingestion bounds, ledger tampering, loopback-only network policy, response-size limits, redirect rejection, live model inventory parsing, and combined authorization decisions.

## Remaining integration gates
1. Adapt the local TeamBridge ledger/dispatcher to call the composed authorization gate before enqueue and again before dispatch.
2. Publish dashboard metrics from measured worker heartbeats—not configured worker counts.
3. Add opt-in PDF and OCR adapters with explicit size/time limits.
4. Add Playwright only behind a browser-read/browser-write grant split and per-domain policy.
5. Run resource-aware, commit-bound end-to-end tests before enabling model workers.
