# Swarm observability

observability.cjs is a Node-built-ins-only telemetry core. It provides a versioned event envelope (traceId, spanId, parent span, service, Dot and capability tags), AsyncLocalStorage span propagation, a bounded FIFO ring, deterministic trace-level sampling, redaction, and replayable counters/gauges/histograms.

## Instrumentation

- SpecialistRouter({ telemetry }) emits routing spans, queue gauges, route counters, duration histograms, and observed routing accuracy.
- DotLeaseCoordinator({ store, telemetry }) emits claim/heartbeat/revoke/commit spans and lease/commit metrics. A successful commit records the receipt hash inside the active trace.
- decide(votes, { telemetry }) emits a consensus span, decision outcome counter, and approval-ratio gauge.
- Call telemetry.counter/gauge/histogram for admission/shed, inference/quota and other runtime events. Metric names are caller-defined; labels must remain low-cardinality and must never contain prompt text or secrets.
- telemetry.health() reports buffer and error state. The owning service must expose this report through its health route; this library deliberately does not invent an HTTP server or endpoint.

## Boundedness and sampling

The ring retains at most capacity events (default 2048). Sampling is deterministic by trace, not by individual span event: once a root trace is selected, all of its span starts/ends and receipt-correlation events remain present. Unselected traces are omitted. The metrics registry is independent of event sampling so aggregate metrics remain exact. Metric label cardinality must be controlled by callers.

## Validation

Run node --test UnifiedField/SpiritRuntime/observability.test.cjs and the existing SpiritRuntime suites. Tests cover a 10,000-event load with a 256-event cap, sampled trace completeness, receipt correlation, redaction, metric ground truth/replay, health, and runtime P95 timing. P95 is measured at runtime; no hardware-independent threshold is claimed.

This is in-process observability, not a distributed collector. Events are held in memory and are not persisted. The health object is a library report, not a network endpoint until a hosting service wires it. Inference/quota metric hooks are exposed for inference adapters to call; they do not imply external provider usage or token-cost verification.
