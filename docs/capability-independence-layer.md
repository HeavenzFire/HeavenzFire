# Capability Independence Layer (CIL) v0.2

## Goal
Build a user-controlled capability layer that reduces dependence on subscription-bound services through local-first models, open formats, replaceable adapters, and auditable workflows. This is an independent implementation strategy—not a way to defeat another provider's authentication, paywall, rate limits, or access controls.

## Delivered primitives
- **Permissioned tool registry:** unknown tools and missing grants fail closed.
- **Deterministic model router:** selects the least-cost available backend that satisfies requested capabilities. Local backends are preferred; unavailable endpoints are never treated as live; there is no implicit paid fallback.
- **Bounded text ingestion:** normalizes bounded UTF-8 text and creates a SHA-256 content identity. PDF/OCR/browser adapters remain separate follow-on integrations.
- **Tamper-evident evidence ledger:** append-only JSONL records with a deterministic SHA-256 hash chain and verification.
- **Measured loopback runtime discovery:** capability_independence.runtime probes only explicitly supplied HTTP loopback endpoints, caps time and response size, rejects redirects, and discovers model IDs only from live Ollama or llama.cpp inventories. It does not read credentials, follow external redirects, or contact cloud providers.

## Runtime adapter

Example:

    from capability_independence.runtime import RuntimeEndpoint, discover_local_backends, runtime_snapshot
    services = runtime_snapshot([
        RuntimeEndpoint("inference-fabric", "http://127.0.0.1:11820/health"),
        RuntimeEndpoint("orchestrator", "http://127.0.0.1:18797/health"),
    ])
    backends = discover_local_backends()

The returned service and model availability is measured at probe time. A configured URL, historical success, or worker registry entry is not proof of current availability. The adapter is intentionally read-only; it does not start processes or enqueue tasks.

## Existing autonomy integration
CIL complements the repository's bounded autonomy control plane. A future worker adapter must check both the existing ternary policy and CIL tool grants immediately before execution. APPROVE is not an OS security boundary: enforce filesystem, process, network, and memory limits outside Python as well.

## Evidence boundaries
The runtime adapter reports endpoint reachability and advertised model IDs, not semantic model quality, sustained availability, or successful task execution. A separate bounded inference smoke test and independent output validation are required before promoting a backend or worker. No physical hardware or quantum advantage is implied by these software components.

## Verification

    python -m unittest tests.test_capability_independence tests.test_capability_runtime -v

All code uses the Python standard library. Tests cover capability grants, deterministic routing, no implicit cloud fallback, ingestion bounds, ledger tampering, loopback-only network policy, response-size limits, redirect rejection, and live model inventory parsing.

## Next integration gates
1. Compose CIL grants with the existing ternary autonomy policy at the worker dispatch boundary.
2. Add opt-in PDF and OCR adapters with explicit size/time limits.
3. Publish dashboard metrics from measured worker heartbeats—not configured worker counts.
4. Add Playwright only behind a browser-read/browser-write grant split and per-domain policy.
5. Run resource-aware, commit-bound end-to-end tests before enabling model workers.
