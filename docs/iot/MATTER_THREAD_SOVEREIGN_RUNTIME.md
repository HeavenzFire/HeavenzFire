# Matter / Thread Sovereign Runtime

**Repository:** HeavenzFire/HeavenzFire  
**Worker:** IOT-MATTER-THREAD-1  
**Branch:** worker/matter-thread-iot-20261214

## Scope

Adds a Python-standard-library policy core and adapter contracts for a local-first Matter/Thread deployment. It does not include a Matter SDK, Thread radio driver, border-router firmware, MQTT broker, CoAP server, secure element integration, or hardware commissioning implementation.

## Security model

- Enrollment is bound to one configured owner identifier.
- Origins are exact-match HTTPS or loopback allowlist entries. Empty policy means deny all.
- Unknown devices and unapproved destinations are denied.
- No discovery, scanning, telemetry, advertising, cloud calls, DNS resolution, or outbound socket code exists in this package.
- Seraphim watcher records local policy and health events and marks a device isolated after an egress denial.
- Offline event queue is bounded and raises on overflow rather than silently dropping data.
- Firmware helper demonstrates payload digest plus HMAC-SHA256 verification only. This is a reference mechanism, **not** asymmetric firmware signing, secure boot, attestation, anti-rollback storage, or a production key-management design.

## Fractal hierarchy

The FractalNode primitive supports a parent/child graph shape. Intended deployment topology:

device -> room/edge node -> local Matter fabric coordinator -> sovereign fabric

This branch does not automatically instantiate workers or recursively delegate authority. Each level needs a separately provisioned identity and narrower policy.

## Matter / Thread adapter boundary

MatterAdapter and ThreadBorderRouterAdapter are protocols only. Implementations must be selected and tested against actual supported hardware and a vetted Matter/Thread stack. Commissioning secrets must be supplied out-of-band and never written to the journal. Thread dataset bytes must not be logged.

## Verification

Run from repository root:

    python -m unittest discover -s tests -p 'test_matter_thread*.py' -v

Unit tests validate local policy behavior, not RF connectivity or Matter certification.

## Evidence ledger

| Claim | Status | Evidence / limitation |
|---|---|---|
| Owner-bound enrollment | Implemented in code | Unit tests reject mismatched owner |
| Exact allowlist / default-deny | Implemented in code | Tests cover allow, deny, wildcard and lookalike origins |
| Watcher isolation on denied egress | Implemented in code | Test checks health and journal |
| Bounded offline queue | Implemented in code | Test checks explicit overflow |
| Firmware authenticity | Partial reference only | HMAC demonstration; no asymmetric key custody or secure boot |
| Matter commissioning | Not implemented | Adapter contract only; no radio/hardware |
| Thread mesh formation | Not implemented | Border-router contract only; no radio/hardware |
| MQTT/CoAP transport | Not implemented | Event boundary only; no broker/server |
| Zero telemetry | Code-scope observation | No telemetry or network client code added; deployment audit still required |
| Quota-free runtime | Not measured | No service quota integration; endurance not tested |
| Black-swan recovery | Partial primitives only | Isolation and explicit queue overflow; no persistent crash recovery or power-loss test |
| Production readiness | Not established | Requires hardware integration, security review, persistent encrypted journal, CI and field tests |

## Operational guardrails

1. Use only devices and fabrics owned by the operator or explicitly authorized for administration.
2. Keep the allowlist empty until a local endpoint is intentionally provisioned.
3. Do not expose commissioning APIs to WAN interfaces.
4. Store secrets in an OS-backed secret store or secure element; never commit them.
5. Require human approval for firmware rollout and retain a known-good image for rollback.
6. Validate offline behavior by disconnecting WAN and power-cycling test hardware.
