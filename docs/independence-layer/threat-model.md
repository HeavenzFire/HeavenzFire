# W3-8 Independence Layer — Threat Model

**Version:** 0.1  
**Scope:** local-first runtime, identity and keys, endpoint routing, data export/import, browser and host egress controls, offline operation, and fractal worker governance.

## Assets

- Owner root identity, signing keys, recovery material, and approval authority.
- Provider credentials and session tokens used by optional adapters.
- Canonical records, attachments, private conversations, local model prompts/results, and audit ledger.
- Endpoint registry, allowlists, policy versions, model inventory, and runtime configuration.
- Worker grants, budgets, queued tasks, signatures, and provenance.
- Integrity and availability of the local runtime and export bundles.

## Trust boundaries

1. Owner device ↔ operating system / hardware key store.
2. HeavenzFire supervisor ↔ local inference servers and tools.
3. Local runtime ↔ remote provider adapter.
4. Browser page ↔ Service Worker ↔ browser extension ↔ host network boundary.
5. Parent worker scope ↔ child worker scope.
6. Export staging ↔ removable media / backup destination / import staging.
7. GPT or Muse drafting/verification ↔ owner-controlled release authority.

## Adversaries and failure sources

- Malicious or compromised model output attempting prompt injection, tool misuse, or secret exfiltration.
- Compromised local plugin, dependency, model artifact, browser extension, or runtime process.
- Remote endpoint impersonation, DNS rebinding, redirect escape, TLS downgrade, or credential theft.
- Malicious or malformed imported bundle: path traversal, decompression bomb, oversized records, duplicate IDs, schema confusion, forged manifest.
- Stolen device, compromised OS account, malicious administrator, or physical access to recovery material.
- Worker compromise, collusion, stale grants, replay, privilege escalation, or fabricated heartbeat.
- Provider outage, account closure, API change, export omission, rate limiting, or vendor lock-in.
- Browser/OS telemetry outside the Service Worker's origin scope or outside the controlled egress boundary.
- Accidental owner misconfiguration, expired certificates, clock drift, disk exhaustion, and corrupted storage.

## Security objectives

- Confidentiality: secrets and private data are disclosed only to explicitly authorized local or remote components.
- Integrity: owner policy, exports, evidence, and release approvals are cryptographically verifiable.
- Availability: core local operations remain available without hosted providers or internet access.
- Accountability: every authority change and consequential export has actor, scope, reason, timestamp, and digest.
- Portability: canonical records remain readable without the original vendor or application.
- Non-escalation: no child worker, model, adapter, or verifier can grant itself authority.
- Honest degradation: missing controls are surfaced as degraded/PENDING, never reported as success.

## Attack paths and required controls

| Attack path | Primary controls | Detection / evidence |
|---|---|---|
| Prompt injection requests a secret or remote upload | Treat model output as untrusted; tool allowlist; no secrets in prompt context; approval gate | denied dispatch record; red-team fixture |
| Ollama endpoint spoofed or remote host substituted | Loopback allowlist; exact host/port; no proxy; redirects rejected; runtime probe | endpoint-policy test; socket/packet capture |
| Hidden cloud fallback when local model fails | Local-only default; explicit expiring remote grant; no implicit fallback | offline test proves no remote DNS/socket |
| Provider token leaked to model/log/export | OS secret store; secret references only; structured redaction; export denylist | secret canary scan of logs, prompts, bundle |
| Owner signing key stolen | Hardware/OS protected key; key separation; revocation; read-only fail-safe | rotation/revocation drill; signed event chain |
| Forged or altered export | Canonical manifest; per-file digests; owner signature; schema validation | tamper test must fail import |
| Malicious archive import | Staging, path normalization, size/file-count limits, symlink rejection, decompression ratio cap | traversal/bomb fixtures |
| Telemetry bypasses browser filter | Host egress enforcement; browser rules only defense-in-depth; packet tests | blocked canary destinations; firewall counters |
| SW falsely treated as universal blocker | Scope-limited design; no claim outside controlled origin | cross-origin and browser-internal negative tests |
| Child worker escalates permissions | Parent ceilings; grants signed, scoped, expiring; deterministic policy composition | escalation fixtures all DENY |
| Replay of stale task/grant | Nonce/idempotency key; expiry; monotonic sequence; policy revalidation | replay and stale-grant tests |
| Offline queue fills disk | Quotas, bounded payloads, retention, operator alert | quota exhaustion test |
| Clock drift invalidates expiry | Trusted local monotonic time for durations; wall-clock uncertainty policy | skew test; fail closed for ambiguous expiry |

## Risk acceptance rules

- Critical: key disclosure, unauthorized external egress, forged owner approval, silent remote fallback, or unauthorized export. Release blocker; no risk acceptance by a worker.
- High: import path traversal, privilege escalation, stale-grant replay, or loss of audit integrity. Release blocker until mitigated and retested.
- Medium: provider outage, partial export, model unavailability, or degraded browser filter. Must degrade visibly and preserve local work.
- Low: cosmetic UI or non-security metadata issue. May be deferred with owner-visible issue and no impact to security claims.

## Residual risks / explicit limitations

- A compromised operating system or malicious administrator can observe local plaintext and may bypass application-level controls. Hardware-backed keys and host firewall rules reduce but do not eliminate this risk.
- A browser Service Worker cannot block all browser, extension, OS, or cross-origin traffic. Host-level egress enforcement is required for the controlled machine.
- uBlock Origin behavior depends on browser support, extension permissions, filter-list freshness, and browser configuration.
- A local model can hallucinate, disclose context it receives, or generate unsafe instructions. Local execution is not equivalent to trusted output.
- Cryptographic signatures prove possession of a key and integrity of signed bytes; they do not prove the underlying claim is true or that the key holder was uncompromised.
- Provider-native exports may omit hidden state, deleted content, metadata, or inaccessible files. Migration reports must disclose gaps.
- Full-device independence requires separate OS, firmware, supply-chain, backup, and physical-security work beyond this layer.

## Verification rule

A control is not considered implemented because it is described here. Each control must have a test, observable evidence, a named verifier, and an owner disposition. Evidence records use the naming contract in `acceptance-tests.md`.
