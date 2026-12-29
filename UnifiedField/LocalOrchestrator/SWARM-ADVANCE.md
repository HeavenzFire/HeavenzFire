# Swarm advance v1

Additive LocalOrchestrator capability module; existing production dispatch defaults and task routes are unchanged.

- Agent parity: exact 16-role identity/dependency parity plus acyclic DAG validation.
- Hybrid routing: offline-first; online excluded unless policy allows it, a human approval is present, and the task is public with external-data use explicitly allowed. Offline endpoints must be loopback HTTP; online endpoints must be HTTPS and use a non-local hostname/public IPv4 literal. Loopback, private, link-local, carrier-grade NAT, metadata, documentation, benchmarking, and additional IANA special-use IPv4 ranges are rejected for online routes; IPv6 literals remain conservatively rejected. `resolvePublicOnlineEndpoint` resolves every DNS answer, rejects the entire answer set if any address is private, special-use, or IPv6, and returns a hostname-bound pinned `lookup` callback for the HTTPS connection. The caller must pass that callback to its HTTPS transport; `negotiateRoute` remains a syntactic preflight and does not itself open sockets. Enforce network egress policy at connection time as defense in depth.
- Route ranking: offline candidates by active/capacity ratio, observed latency, then stable ID; online routes follow offline routes.
- Self-healing: bounded circuit breaker with OPEN, one HALF_OPEN probe, and success reset.
- Failover: retryable failures only, max eight attempts. The executor rejects side-effecting multi-attempt runs without a non-empty idempotency key before dispatch and passes the same key plus a 1-based attempt number to each route.

Run: node --test UnifiedField/LocalOrchestrator/swarm-advance.test.cjs

Acceptance gates cover DNS resolution failure, empty/mixed/private answer rejection, public-address deduplication, hostname-bound lookup pinning, and parity, drift/cycle rejection, offline-first choice, online approval/data clearance, unhealthy-route abstention, online SSRF destination filtering (including additional special-use IPv4 ranges), single half-open probe, stale-generation completion fencing, retryable-only failover, policy-denial stop, pre-dispatch idempotency enforcement for side effects, stable key propagation across attempts, and single-attempt side-effect compatibility. These deterministic in-process tests do not prove live providers, independent agent execution, production availability, DNS resolution behavior, or a receipt. The module is not yet wired into the production dispatch path.
