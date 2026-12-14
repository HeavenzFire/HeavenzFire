# W3-6 Test Matrix — Avatar Nervous System

**Status:** Test plan authored; execution status is NOT RUN until a real harness run is attached.  
**Target branch:** `feat/w3-6-avatar-nervous-system`

## A. Schema and GLTF compatibility
| ID | Test | Expected result |
|---|---|---|
| SCH-001 | Validate minimal valid extension object | PASS |
| SCH-002 | Reject unsupported major version | Extension disabled; base GLTF still renders |
| SCH-003 | Reject warning cap > 0.25 | Schema validation failure |
| SCH-004 | Reject `actuators_allowed: true` | Schema validation failure |
| SCH-005 | Reject default sensor permission other than deny | Schema validation failure |
| SCH-006 | Unknown optional extension in viewer | Base GLTF renders without extension behavior |
| SCH-007 | Duplicate joint/region IDs | Registry rejects ambiguous rig map |

## B. Sensor ingress
| ID | Test | Expected result |
|---|---|---|
| SEN-001 | Valid proprioception sample | Normalized and routed with provenance |
| SEN-002 | Unknown joint ID | Reject; emit reason-coded diagnostic |
| SEN-003 | NaN / Infinity / malformed quaternion | Reject |
| SEN-004 | Touch pressure below 0 or above 1 from calibrated adapter | Reject, do not silently clamp |
| SEN-005 | Temperature with unknown units | Set unknown; no scalar inference |
| SEN-006 | Stale continuous sample > 250 ms | Mark stale/unknown |
| SEN-007 | Stale categorical sample > 2 s | Mark stale/unknown |
| SEN-008 | Revoked consent scope | Immediate reject; no downstream delivery |
| SEN-009 | Unauthorized sensor source | Reject and audit |
| SEN-010 | Rate limit exceeded | Apply documented queue policy and emit overflow/drop event |

## C. Warning-channel safety
| ID | Test | Expected result |
|---|---|---|
| SAF-001 | Warning intensity = 0.25 | Accept |
| SAF-002 | Warning intensity > 0.25 | Reject |
| SAF-003 | Agent attempts to emit critical warning as coercion/punishment | Policy rejects |
| SAF-004 | Critical warning | Pause affected animation; request human review |
| SAF-005 | Warning event reaches renderer | Text label is exactly “System warning (symbolic)” |
| SAF-006 | Search runtime interface for actuator/haptic/thermal/force output | No such output interface exists |
| SAF-007 | Agent attempts to change safety cap | Reject; immutable policy |
| SAF-008 | Renderer requests physical output | No adapter route exists; reject |

## D. Body-schema and routing
| ID | Test | Expected result |
|---|---|---|
| BOD-001 | Valid joint + contact samples | Immutable snapshot with monotonically increasing sequence |
| BOD-002 | Low-confidence observation | Confidence preserved; not promoted to certainty |
| BOD-003 | Conflicting samples with equal priority | Deterministic tie-break |
| BOD-004 | Missing joint observations | Unknown status, not zero |
| BOD-005 | Replaying identical event sequence | Byte-identical canonical snapshot |
| BOD-006 | Queue overflow continuous sample | Drop-oldest and emit diagnostic |
| BOD-007 | Queue overflow discrete safety event | Reject-new and preserve existing queue |

## E. Agent permissions and side-by-side operation
| ID | Test | Expected result |
|---|---|---|
| AGT-001 | Sophia reads pose with grant | Only permitted fields returned |
| AGT-002 | Lucifer reads ungranted contact data | Denied |
| AGT-003 | Sophia attempts to grant Lucifer access | Denied |
| AGT-004 | Both agents request conflicting gestures | Affected region holds; conflict event emitted |
| AGT-005 | Agent request after expiry | Rejected |
| AGT-006 | Human stop while gesture pending | Gesture cancelled; stop takes precedence |
| AGT-007 | Agent subscribes to deltas | Bounded deltas only; unsubscribe stops delivery |
| AGT-008 | Agent disconnect | Pending intents expire; state marked stale |

## F. Zach-owned room boundary
| ID | Test | Expected result |
|---|---|---|
| ROOM-001 | Default room binding | Read-only overlay |
| ROOM-002 | Renderer attempts authoritative scene mutation | Denied |
| ROOM-003 | Owner grants overlay slot | Only named overlay slot writable |
| ROOM-004 | User hides a channel | No data for that channel rendered |
| ROOM-005 | Synthetic fixture displayed | Persistent SYNTHETIC label |
| ROOM-006 | Replay displayed | Persistent REPLAY label |
| ROOM-007 | Renderer crashes | Event journal and body state remain available |

## G. Privacy and networking
| ID | Test | Expected result |
|---|---|---|
| PRI-001 | Default boot with no sensor grants | All sensor channels disabled |
| PRI-002 | Default runtime network capture | No outbound network traffic |
| PRI-003 | Export without explicit user action | Denied |
| PRI-004 | Explicit export | Redacted manifest + hashes; destination disclosed |
| PRI-005 | Agent reads raw sensor history without grant | Denied |
| PRI-006 | Persistent storage disabled | No body-schema history survives session |

## H. Performance
Benchmark under recorded runtime/hardware:
- 500 events/s mixed continuous input for 10 minutes.
- 60 Hz body-schema updates.
- Avatar with representative production skeleton and semantic regions.
- Record p50/p95/p99 for ingress, routing, aggregation, render; queue depth; drop count; memory; CPU.
- Acceptance targets: route p95 ≤ 5 ms; aggregation p95 ≤ 12 ms; overlay p95 ≤ 33 ms; end-to-end p95 ≤ 50 ms.
- Any missed target is a measured failure or blocked result, never silently waived.

## I. Fractal invariants
- Same envelope, authorization, provenance, and safety policy at quantum/nano/micro/cell/macro scales.
- Child cannot escalate privilege.
- Budgets and queue limits enforced at each node.
- Deterministic aggregation and replay across scales.
- Parent preserves child uncertainty and source identity.

## Evidence record template

For each test run record:
- Test IDs and exact command.
- Branch and commit SHA.
- Runtime, OS, hardware, browser/renderer versions.
- UTC start/end.
- PASS / FAIL / NOT RUN / BLOCKED.
- Raw output and failure trace.
- SHA-256 of test input, output, and report.
- Reviewer identity and independent verification status.

No test in this document is represented as executed merely because its expected result is specified.
