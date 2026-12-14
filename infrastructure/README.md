# W6-1 — Sovereign Infrastructure Architecture

**Status:** PROPOSED / IMPLEMENTATION IN THIS BRANCH ONLY  
**Owner:** UNASSIGNED — no production deployment permitted  
**Control-plane target:** `http://127.0.0.1:8765`

## 1. Design intent

The machine-readable origin and ownership register is [origins.json](origins.json). It distinguishes repository stewardship from legally assessed ownership and records each component's source path, status, runtime, and capability boundary.

Provide a durable, locally owned infrastructure layer that remains useful without internet access. Online services are adapters, never authorities over local data or a prerequisite for core operation. The control plane is a small loopback-only policy and status service; it does not execute shell commands, deploy workloads, merge code, or grant agent capabilities.

## 2. Topology

```text
                       OPTIONAL ONLINE TRUST ZONE
         GitHub / signed release metadata / approved remote peers
                              |
                    authenticated adapter
                    bounded outbound HTTPS
                              |
+-----------------------------+----------------------------------+
| LOCAL TRUST ZONE                                                |
|  127.0.0.1:8765  Infrastructure Control Plane                  |
|  - service health / inventory / policy snapshot                 |
|  - offline-first mode and online readiness gate                 |
|  - deterministic workload placement plan                       |
|  - no arbitrary execution / no auto-deploy                      |
|           |                 |                 |                  |
|        PeerLink          Orchestrator       Inference Fabric     |
|        :18990            :18797             :11820               |
|           |                 |                 |                  |
|       approved local workers / adapters / model providers       |
|       Ollama :11434; llama.cpp :11801 (provider backends)        |
|  local append-only event journal + signed release manifests     |
+------------------------------------------------------------------+
```

**Important port conflict:** repository notes report port 8765 occupied by an external/system listener (PID 4) returning HTTP 401. This service MUST refuse to start if 8765 is occupied. Do not kill, reconfigure, proxy around, or claim ownership of that listener. The desired port is unavailable until the human operator resolves ownership through normal host administration and verifies it is safe. Tests use an ephemeral port and do not touch 8765.

## 3. Service boundaries and ownership

| Component | Authority | Boundary |
|---|---|---|
| Infrastructure control plane | Local policy snapshot, readiness, placement proposal | Loopback only; no shell or task execution |
| PeerLink | Authenticated peer/session transport | Existing service owns its listener and protocol |
| Orchestrator | Task lifecycle and role scheduling | Existing service owns its queue and approval contract |
| Inference Fabric | Model discovery and inference routing | Existing fabric remains authoritative; providers are not direct agent entrypoints |
| Offline journal | Local durable intent/evidence | Append-only records, idempotency, integrity checks; no automatic replay |
| Online adapters | Narrow remote operations | Explicit allowlist, TLS, exact host allowlist, bounded timeout, no redirects |
| Release manager | Artifact verification and activation proposal | Human approval required; no self-deploy |

Never create duplicate authorities for queues, identities, approvals, model registries, or audit ledgers. Integrate through versioned adapters and preserve each service's owner.

## 4. Offline / online state model

- **OFFLINE (default):** local work, local models, local journal, local verification remain available. Network-dependent work queues or pauses.
- **ONLINE_PENDING:** online operation requested but not independently verified.
- **ONLINE:** enabled only after a trusted connectivity verifier succeeds and required adapter policy is satisfied.
- **DEGRADED:** a required local dependency is unavailable or integrity checks fail; no privilege expansion or silent provider substitution.
- **MAINTENANCE:** operator-controlled stop state.

The initial implementation defaults to OFFLINE. No internet connectivity detector is shipped; the service cannot infer online status from an operator-supplied boolean. A future verifier must perform bounded TLS verification against allowlisted endpoints and report evidence with timestamp and expiry. Stale or missing evidence means OFFLINE / ABSTAIN.

## 5. Quantum-classical hybrid policy

This is a routing and evidence architecture, not a claim that quantum hardware is installed or available.

1. Classical CPU/GPU execution is the default, deterministic baseline.
2. A hybrid plan may be proposed only when a quantum adapter is independently registered with provider identity, interface version, calibration/health evidence, workload compatibility, cost ceiling, and expiry.
3. Without that evidence, the planner returns `CLASSICAL_ONLY` with an explicit reason. It never labels classical simulation as quantum execution.
4. Hybrid jobs preserve classical input, seed, baseline, quantum circuit/parameters, shots, calibration snapshot, output, and comparison metrics.
5. Quantum results remain advisory until validated against the classical baseline and workload-specific criteria. No safety-critical actuation or high-impact decision may depend solely on a quantum result.
6. Route changes are explicit and recorded; no silent algorithm substitution.

## 6. Permanent software / origin ownership

- Canonical source remains the user-owned GitHub repository and its documented default branch.
- Every service, schema, adapter, workflow, and release has a stable origin path, owner, license/provenance record, version, and dependency inventory.
- Avoid hosted-only dependencies for essential local operation. Export formats must be documented and machine-readable.
- Third-party code is included only with license compatibility, source URL, immutable version/hash, and update owner recorded.
- Secrets, signing keys, private user data, and local state never enter Git.
- No telemetry, ads, tracking identifiers, or third-party analytics are part of the control plane.
- Local origin and release manifests are content-hashed; signatures are required before an artifact is treated as an approved release.

## 7. Deployment lifecycle

1. Build from a clean checkout at an exact commit; pin runtime and dependencies.
2. Run unit, integration, security, dependency, and secret scans.
3. Produce an SBOM and SHA-256 manifest for the complete artifact.
4. Verify signature and provenance before staging.
5. Preflight loopback bind and port ownership. If 8765 is occupied, abort; do not terminate an unknown listener.
6. Stage into a versioned directory; never overwrite the last known-good release.
7. Start in OFFLINE / read-only mode; verify health, authenticated state, expected version, and no unexpected egress.
8. Require named human approval bound to the artifact digest and deployment target before switching the active version.
9. Preserve the previous version and state snapshot until post-deploy checks pass.
10. Record result, operator, timestamps, hashes, and evidence location.

No deployment is authorized by this branch. Owner is UNASSIGNED and host-level port 8765 ownership is unresolved.

## 8. Rollback

- Stop accepting new control-plane requests; preserve the journal and logs.
- Revert the active-version pointer to the last known-good immutable release.
- Restore only a verified compatible configuration/state snapshot; do not overwrite newer user data.
- Restart in OFFLINE mode, verify health/version, and check that no unknown listener was disturbed.
- If rollback verification fails, remain stopped and require operator intervention.
- Keep failed artifacts and redacted evidence for diagnosis; never silently delete audit evidence.
- Rollback is not complete until the previous version and required local data are verified.

## 9. Security and privacy invariants

- Bind exactly to 127.0.0.1; no LAN, wildcard, public listener, tunnel, or funnel.
- Bearer token required for all control endpoints; health exposes no secrets or user data.
- Constant-time token comparison; bounded request body; no permissive CORS.
- No shell, filesystem browsing, process launch, code execution, auto-merge, auto-deploy, or autonomous privilege escalation.
- Unknown/stale policy evidence abstains; invariant failure denies.
- No telemetry or analytics egress. Network adapters are opt-in and allowlisted.
- Human stop-work overrides all automated plans.

## 10. Acceptance / evidence

Run from repository root:

```bash
node --test infrastructure/control-plane/control-plane.test.cjs
```

Tests cover loopback binding, authenticated state, safe OFFLINE transition, online fail-closed behavior without a verifier, explicit hybrid capability gating, and rejection of unknown routes. They do not prove host deployment, Windows service behavior, port 8765 availability, network isolation, quantum hardware availability, or independent security review.

## 11. Release blockers

- Named human service owner and approver.
- Resolve and verify existing port 8765 ownership.
- Implement and independently review a real connectivity verifier.
- Add signed approval artifacts, key custody/rotation, and release provenance.
- Add durable control-plane event journal and crash recovery.
- Add host-specific Windows deployment/rollback automation and test it on the target machine.
- Verify no telemetry/egress with runtime capture.
- Muse independent review; Zach approval; no merge to main without separate authorization.
