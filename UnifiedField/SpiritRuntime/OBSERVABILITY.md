# Swarm observability

observability.cjs is a Node-built-ins-only telemetry core. It provides a versioned event envelope (traceId, spanId, parent span, service, Dot and capability tags), AsyncLocalStorage span propagation, a bounded FIFO ring, deterministic trace-level sampling, recursive credential redaction, and replayable counters/gauges/histograms.

## Instrumentation

- SpecialistRouter({ telemetry }) emits routing spans, queue gauges, route counters, duration histograms, and observed routing accuracy.
- DotLeaseCoordinator({ store, telemetry }) emits claim/heartbeat/revoke/commit spans and lease/commit metrics. A successful commit records the receipt hash inside the active trace.
- decide(votes, { telemetry }) emits a consensus span, decision outcome counter, and approval-ratio gauge.
- instrumentAdmissionController(controller, telemetry) wraps the backpressure controller without mutating its frozen API; it emits admitted/shed counters and active/queue-depth gauges.
- instrumentQuotaGuard(guard, telemetry) records inference admissions/denials, quota used/remaining gauges, and quota operation latency.
- instrumentInferenceLedger(ledger, telemetry) records receipt append spans and audit correlation.
- createHealthHandler(telemetry) returns a Node HTTP handler for the health report. The hosting server must mount it on its chosen health path; this library does not silently create a listener.
- Wrap a complete dispatch operation in telemetry.runSpan/runSpanSync (for example, swarm.dispatch) so nested routing, lease and commit spans inherit one trace ID.
- Use telemetry.counter/gauge/histogram for additional capability-specific signals. Labels must remain low-cardinality and must never contain prompt text or secrets.

## Boundedness and sampling

The ring retains at most capacity events (default 2048). The metric registry also caps distinct series (256 by default) and counts rejected new label series in droppedMetricSeries, preventing unbounded label-cardinality growth. Sampling is deterministic by trace, not by individual span event: once a root trace is selected, all of its span starts/ends and receipt-correlation events remain present. Unselected traces are omitted. The metrics registry is independent of event sampling so aggregate metrics remain exact. Metric label cardinality must be controlled by callers.

## Validation

Run node --test UnifiedField/SpiritRuntime/observability.test.cjs and node --test UnifiedField/SpiritRuntime/observability-integrations.test.cjs, followed by the existing SpiritRuntime suites. Tests cover a 10,000-event load with a 256-event cap, sampled trace completeness, receipt correlation, redaction, metric ground truth/replay, admission and quota instrumentation, health-handler output, and runtime P95 timing. P95 is measured at runtime; no hardware-independent threshold is claimed.

This is in-process observability, not a distributed collector. Events are held in memory and are not persisted. The health handler is a report adapter; availability depends on the hosting service mounting it. External provider usage and token-cost verification are not asserted.
