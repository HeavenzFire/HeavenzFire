# W6-2 Security Architecture — HeavenzFire

Status: design baseline / branch implementation. This document defines enforceable security invariants for offline-first and online-connected deployments. It does not claim an independent penetration test, production certification, or Muse verification.

## 1. Security objectives and trust boundaries

Primary objectives: protect people and data; preserve local ownership; prevent unauthorized execution and data egress; make actions attributable and reversible; retain useful operation during network loss.

Trust zones:
1. **Host boundary** — OS account, kernel, hardware, disk encryption, boot chain. The application cannot defend a compromised kernel or malicious firmware.
2. **Local control plane** — default listener `127.0.0.1:8765`. Loopback is not an authorization boundary: require authenticated local clients, per-request authorization, CSRF/origin checks for browser clients, and strict request limits. Never bind to `0.0.0.0` by default.
3. **Worker sandbox** — each worker is an untrusted workload with a unique identity, isolated filesystem, bounded CPU/RAM/GPU/time, no ambient credentials, and denied network by default.
4. **PeerLink / remote fabric** — mutually authenticated encrypted links; explicit peer enrollment and revocation; no trust based solely on private-network membership.
5. **External providers** — models, registries, package repositories, APIs, and user-supplied artifacts are untrusted inputs.
6. **Quantum/classical boundary** — quantum backends, simulators, calibration data, circuits, result payloads, and classical post-processing are separate trust domains. Treat remote quantum job providers as external processors; minimize submitted data and validate returned results.

Security invariant: no component gains authority merely because it is inside the same process, machine, network, swarm, or quantum/classical workflow.

## 2. Threat model

| Threat | Example / impact | Required controls |
|---|---|---|
| Malicious or compromised worker | Reads vault data, abuses host tools, pivots laterally | Per-worker sandbox, deny-by-default capabilities, no host mounts, egress deny, quotas, disposable runtime |
| Prompt/data injection | Untrusted documents or model output cause tool misuse | Treat model output as data; typed tool schemas; policy decision outside model; human approval for destructive/high-impact actions |
| Credential theft | Tokens leak through logs, env, crash dumps | Short-lived scoped credentials, secret broker, redaction, no secrets in prompts or worker env, rotation/revocation |
| Supply-chain compromise | Dependency, model, container, action, or update is replaced | Lockfiles, hashes, signed provenance, SBOM, source allowlist, offline mirror, review and reproducible build checks |
| Network attacker / rogue peer | Spoofing, replay, MITM, unauthorized peer enrollment | TLS 1.3, mutual authentication, peer allowlist, nonce/timestamp/replay window, key rotation |
| Local browser abuse | DNS rebinding, CSRF, malicious extension/site | Loopback-only bind, strict Host/Origin validation, CSRF token, no wildcard CORS, browser session auth |
| Data exfiltration | Model or worker sends private data externally | Default-deny egress, explicit destination grants, content minimization, audit events, offline mode |
| Ransomware / destructive action | Worker encrypts or deletes state | Read-only inputs, append-only event ledger, versioned encrypted backups, restore drills, approval gates |
| Model poisoning / unsafe model | Malicious GGUF or remote model behaves adversarially | Model hashes/signatures, provenance, isolated inference, eval gate, output treated as untrusted |
| Quantum result manipulation | Provider returns fabricated or stale result | Job IDs, signed request/result envelope where supported, freshness checks, classical verification, reproducible fallback |
| Denial of service | Queue, parser, GPU, or job floods | Per-identity quotas, bounded queues, payload caps, timeouts, circuit breakers, backpressure |
| Insider / confused deputy | Authorized operator or service misuses privilege | Separation of duties, least privilege, approvals, tamper-evident audit, periodic access review |

Assumptions and exclusions: physical access, firmware compromise, kernel compromise, malicious administrators, and provider-side compromise cannot be fully prevented by application controls. They must be documented as residual risks.

## 3. Zero-trust authorization

Every request is evaluated on **subject + action + resource + context**. Default decision is DENY; ABSTAIN means no execution and escalation. Use the project ternary convention consistently: `-1 DENY / 0 ABSTAIN / +1 ALLOW`. Only a deterministic policy engine may turn an allow decision into execution; an LLM may propose but never authorize.

Required checks:
- Authenticate the caller and workload identity on every request.
- Authorize each operation against explicit resource and capability scopes.
- Bind approvals to a canonical action digest, target, expiry, and one-time nonce.
- Re-check authorization at execution time; revoke active sessions and queued jobs when identity is revoked.
- Separate read, write, execute, network, secrets, and administrative capabilities.
- High-impact actions (delete, publish, payments, credential changes, firmware, production deploy) require explicit human approval and a second independent control.
- Record policy version, subject, action digest, decision, reason code, timestamp, and outcome; never record secret values or raw sensitive payloads.

## 4. Sandboxing and runtime containment

Minimum worker profile:
- Separate OS identity / container or microVM per trust tier; use microVMs for hostile code where available.
- Rootless execution; read-only root filesystem; ephemeral writable scratch; no Docker socket, host PID, host network, or broad host mounts.
- Drop all Linux capabilities; enable seccomp and AppArmor/SELinux; apply no-new-privileges.
- CPU, memory, process, file-size, disk, GPU, and wall-clock quotas; kill on budget exhaustion.
- Network namespace with outbound deny by default; explicit destination + port + protocol grants via broker.
- Secrets are not mounted into general workers. Broker injects narrowly scoped short-lived tokens only for a single approved operation.
- Parse archives, documents, images, model files, and circuit descriptions in isolated parsers with size/depth limits.
- Separate model inference from tool execution. Tool broker validates typed arguments and policy decisions.
- Preserve immutable input artifacts and write outputs to a quarantined staging area pending validation.

Windows deployments: use a dedicated low-privilege account, Windows Sandbox / Hyper-V isolation where available, restrictive ACLs, Windows Defender Application Control or equivalent allowlisting, and Windows Firewall default-deny rules. Do not claim Linux namespaces/seccomp are active on Windows.

## 5. Supply-chain security

- Pin dependencies and actions to immutable versions; pin GitHub Actions to full commit SHAs.
- Generate an SBOM (CycloneDX or SPDX) for every release; retain dependency and model provenance.
- Verify release signatures and artifact hashes before installation; reject unsigned or mismatched artifacts.
- Build in isolated runners; do not expose deployment secrets to pull-request jobs.
- Scan dependencies, source, containers, IaC, and secrets; fail on critical findings unless a documented, expiring exception exists.
- Maintain an offline, integrity-checked mirror of approved source packages, model weights, and container images.
- Model registry entries must include origin, license, digest, quantization, intended use, evaluation record, and approval state.
- Updates are staged, signed, atomic, and rollback-capable. No silent auto-update or phone-home behavior.

## 6. Offline / online and quantum-classical operation

Offline mode must remain functional without DNS, cloud identity, remote model APIs, or telemetry. Local keys and policy cache are encrypted; cached grants expire and cannot silently expand. Synchronization uses signed append-only events with conflict detection, not last-writer-wins for security-sensitive state.

Online mode adds only explicitly enabled connectors. Egress policy is visible and auditable. Do not send private prompts, vault contents, identity material, or raw client datasets to external inference or quantum providers without explicit, scoped consent.

For quantum-classical hybrid jobs:
- Circuit source, parameters, calibration snapshots, provider request, provider response, and classical post-processing each receive content digests and provenance.
- Validate circuit size, shots, execution budget, provider identity, job freshness, schema, and result ranges.
- Do not treat quantum output as an authorization signal or proof of correctness. Verify critical outputs classically or against independent baselines.
- Avoid claiming post-quantum security until deployed algorithms, libraries, key sizes, migration paths, and interoperability are verified. Design crypto-agility now; inventory classical public-key use and plan hybrid migration when standards and libraries are operationally ready.

## 7. Incident response

Severity:
- **SEV-1** active compromise, confirmed exfiltration, signing-key compromise, or safety-critical unauthorized action.
- **SEV-2** suspected compromise, malicious artifact, unauthorized peer, or material control bypass.
- **SEV-3** contained vulnerability, policy violation, or availability incident without evidence of compromise.

Runbook:
1. **Detect** — alert on identity anomalies, policy denials, unusual egress, integrity failures, sandbox escapes, signing failures, and abnormal resource use.
2. **Contain** — revoke peer/workload identity; disable connector; isolate host or worker; stop queued jobs; block egress. Preserve volatile evidence when safe.
3. **Preserve** — snapshot immutable logs, event ledger, hashes, package/model digests, affected versions, and UTC timeline. Restrict evidence access.
4. **Eradicate** — rebuild from known-good signed artifacts; rotate/revoke credentials and keys; remove malicious packages/models; invalidate sessions.
5. **Recover** — restore verified backups into a clean environment; validate integrity; re-enable capabilities gradually under heightened monitoring.
6. **Learn** — publish a post-incident report with timeline, root cause, scope, impact, controls that failed, corrective owners, and due dates. Do not expose victim data.

Operational targets (initial design objectives, not measured SLAs): revoke a compromised peer within 5 minutes of confirmed detection; preserve an incident evidence bundle within 15 minutes; restore a critical local service from verified backup within 4 hours. Test these targets before adopting them as commitments.

## 8. Evidence and acceptance gates

This branch supplies architecture and machine-readable baseline policy. Before production approval, collect:
- automated tests for policy defaults and listener/network invariants;
- sandbox escape and egress-denial tests on each supported OS/runtime;
- dependency, secret, SBOM, signature, and provenance scan outputs;
- backup restore and key-revocation drill records;
- offline-mode test with network physically or logically unavailable;
- independent security review and documented residual-risk acceptance;
- Muse verification record. A Git commit or passing unit test is not a substitute for these.

## 9. Ownership and change control

Security policy changes require a reviewed pull request, tests, and a recorded rationale. This worker branch must not merge itself or modify `main`. Production rollout requires separate approval, signed artifacts, canary deployment, health checks, and a tested rollback to the last known-good release.
