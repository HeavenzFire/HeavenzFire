# Capability Independence Layer (CIL) v0.1

## Goal
Build a user-controlled capability layer that reduces dependence on subscription-bound services through local-first models, open formats, replaceable adapters, and auditable workflows. This is an independent implementation strategy—not a way to defeat another provider's authentication, paywall, rate limits, or access controls.

## Delivered primitives
- **Permissioned tool registry:** unknown tools and missing grants fail closed.
- **Model router:** selects the least-cost available backend that satisfies requested capabilities. Local backends are preferred; unavailable endpoints are never treated as live; there is no implicit paid fallback.
- **Text ingestion:** normalizes bounded UTF-8 text and creates a SHA-256 content identity. PDF/OCR/browser adapters are intentionally separate follow-on integrations; no unsupported extraction is claimed.
- **Evidence ledger:** append-only JSONL records with a deterministic SHA-256 hash chain and tamper verification.

## Existing autonomy integration
CIL complements the repository's bounded autonomy control plane. A future worker adapter must check both the existing ternary policy and CIL tool grants immediately before execution. APPROVE is not an OS security boundary: enforce filesystem, process, network, and memory limits outside Python as well.

## Local inference reality
A configured endpoint is not proof of a running model. The earlier workstation check found no listener on Ollama 11434 or candidate ports 1234, 8000, 8080, and 5000. Health probes must establish availability before routing; this release intentionally does not claim that local inference is active.

## Verification
Run:
`python -m unittest tests.test_capability_independence -v`

All code uses the Python standard library. The test suite covers grants, duplicate registration, deterministic routing, no implicit cloud fallback, normalization, size limits, and ledger tamper detection.

## Next integration gates
1. Add live health probes for configured local inference adapters.
2. Add opt-in PDF and OCR adapters with explicit size/time limits.
3. Add a persistent worker adapter that composes CIL grants with `autonomy.evaluate`.
4. Publish dashboard metrics from measured worker heartbeats—not configured worker counts.
5. Add Playwright only behind a browser-read/browser-write grant split and per-domain policy.
