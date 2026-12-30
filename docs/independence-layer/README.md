# W3-8 — Independence Layer: Sovereign Decoupling

**Status:** architecture + acceptance contract; implementation work remains explicitly gated  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/independence-layer-sovereign-decoupling-20261214`  
**Authority:** Zach owns identity, keys, endpoint policy, data release, and final approval. GPT may draft and integrate on this branch. Deterministic tests and a named independent technical reviewer establish technical evidence. The legacy Muse avatar/persona and Zachary Dakota Hulse digital mirror are distinct; neither is a mandatory execution dependency or the digital mirror a technical signer. No merge to `main`, deployment, credential transfer, or external action is authorized by this artifact.

## 1. Mission and non-negotiable invariants

The Independence Layer (IL) makes HeavenzFire useful when ChatGPT, Muse, a cloud provider, a vendor account, or an internet connection is unavailable. It is an independent runtime and data-control plane, not a mechanism for bypassing another service's authentication, subscription, rate limits, or access controls.

1. **Local-first:** local runtime is the default execution target. A remote target is never selected implicitly.
2. **Owner-controlled authority:** Zach owns the root identity, signing keys, endpoint allowlist, export approvals, and recovery decisions.
3. **No silent egress:** unknown destinations, telemetry endpoints, and remote model routes are denied by default.
4. **No secret replication:** private keys, API tokens, recovery codes, and session cookies are never placed in Git, logs, model prompts, export bundles, or browser storage.
5. **Portable data:** canonical data formats and deterministic manifests permit export and independent verification without a HeavenzFire server.
6. **Graceful offline mode:** network loss reduces capabilities explicitly; it does not trigger a hidden cloud fallback or destroy queued local work.
7. **Replaceable providers:** provider adapters are optional edges. Core records, identities, policies, and task formats remain provider-neutral.
8. **Fail closed:** missing policy, unknown identity, invalid signature, stale authorization, or ambiguous endpoint means DENY or ABSTAIN—not best-effort approval.
9. **Evidence over claims:** configured does not mean healthy; reachable does not mean trusted; a passing unit test does not mean production deployment.
10. **Human release gate:** GPT proposes; deterministic tests and a named independent technical reviewer verify exact-head evidence; Zach approves consequential release. The digital mirror may advise but cannot gate execution or technical signoff. No automated actor may self-approve its own release.

## 2. Logical architecture

```text
                    Zach / Owner Authority
            root identity • approval • recovery • revoke
                              |
                    Signed Policy & Trust Store
                              |
          +-------------------+-------------------+
          |                   |                   |
    Local Runtime        Data Sovereignty      Egress Gatekeeper
    supervisor           export/import         default DENY
          |                   |                   |
    Ollama adapter       canonical JSONL       host firewall
    llama.cpp adapter    content-addressed     local DNS policy
    local tools          attachments           uBlock Origin
          |              signed manifests       owned Service Worker
          +-------------------+-------------------+
                              |
                    Fractal Worker Fabric
            quantum → nano → micro → cell → macro
              same invariants at every scope
```

The scale labels describe nested governance and resource scopes. They do not assert that software workers are quantum systems or that quantum effects are being executed. Each child scope inherits the parent's policy ceiling and may narrow permissions, never widen them.

## 3. Local-first runtime and model routing

### Runtime ownership

- Run the supervisor and inference adapters on an owner-controlled machine.
- Bind local-only services to loopback by default (for example, `127.0.0.1`); do not expose Ollama or llama.cpp to a LAN/WAN without a separately reviewed authenticated gateway.
- Keep model weights in an owner-selected directory with disk-space and integrity checks.
- Record model name, exact digest, quantization, runtime version, context limit, hardware profile, and measured load/latency.
- Probe health at use time. A configured endpoint, previous successful probe, or stale worker heartbeat is not evidence of current availability.
- Use bounded timeouts, response-size limits, concurrency limits, cancellation, and resource quotas.

### Routing contract

1. Discover only configured local adapters and live local inventories.
2. Match required task capabilities and policy labels.
3. Select a local backend deterministically using an explicit ranking rule (capability fit, owner priority, measured capacity, then stable backend ID).
4. If no eligible local backend exists, return `LOCAL_BACKEND_UNAVAILABLE`; queue, ask Zach, or abstain.
5. Remote inference is disabled unless Zach creates a scoped, expiring grant naming the provider, endpoint, data classes, purpose, budget, and retention constraint.
6. Never auto-fallback to a paid endpoint, chatgpt.com, muse.ai, or another hosted provider.

Ollama and llama.cpp are interchangeable adapters, not trust authorities. A model response is untrusted input and must pass the same schema, provenance, policy, and action validation regardless of origin.

## 4. Zach-owned identity, keys, and endpoints

### Identity hierarchy

- **Root owner identity:** offline recovery authority; used only to authorize subordinate identities and policy changes.
- **Signing identity:** signs release approvals, export manifests, policy snapshots, and evidence checkpoints.
- **Runtime identity:** least-privilege machine/service identity; cannot mint owner approvals.
- **Worker identity:** per-worker or per-cell scoped identity with expiry, audience, capabilities, and parent lineage.
- **Provider credentials:** optional, isolated adapter secrets; not part of the HeavenzFire root identity.

### Key custody rules

- Generate private keys on an owner-controlled device. Prefer OS-protected key stores or hardware-backed keys when available.
- Private keys remain non-exportable where supported. If a recovery export is necessary, encrypt it with a separately held recovery secret and document the custody ceremony.
- Store public keys, key IDs, algorithms, creation/expiry/revocation metadata, and signatures in the repository; never store private key bytes.
- Use separate keys for release signing, data-bundle signing, and provider authentication. A provider token must never authorize a HeavenzFire release.
- Require dual control for root-key rotation: Zach initiates and confirms; an independently verified ceremony records old-key revocation and new-key activation.
- Rotate on suspected exposure, personnel change, device compromise, or scheduled policy expiry. Revoke immediately on confirmed compromise.
- Do not paste keys or tokens into ChatGPT, Muse, issues, CI logs, telemetry, or prompts.

### Endpoint ownership

Maintain a signed endpoint registry containing: stable endpoint ID, owner, purpose, scheme/host/port, local/remote classification, allowed data classes, authentication reference (secret *name*, not value), TLS pin/CA policy where applicable, timeout, rate/budget limit, expiry, and health evidence timestamp.

- Default allowed endpoint set: loopback-only local services.
- Remote endpoints require an explicit per-purpose grant, TLS, authenticated transport, data minimization, and an expiry.
- Endpoint changes are security-sensitive policy changes and require Zach approval plus a diff in the audit ledger.
- Reject redirects that escape the approved origin; DNS rebinding and private-address changes must be checked at connection time.

## 5. Data portability and export contract

### Canonical export bundle

Use a versioned, provider-neutral bundle with:
- `manifest.json`: schema version, bundle ID, creation time, exporter version, owner identity key ID, included record classes, file inventory, byte sizes, SHA-256 digests, and exclusions.
- `records/*.jsonl`: canonical UTF-8 JSON Lines, stable field names, explicit timestamps/time zones, schema version per record, and stable IDs.
- `blobs/<sha256>`: content-addressed attachments; deduplicate by digest.
- `schemas/`: JSON Schema and migration notes for every exported record version.
- `signatures/manifest.sig`: detached owner signature over canonical manifest bytes (signature algorithm and key ID declared in manifest).
- `README.txt`: restore instructions, tool versions, and known limitations.

### Export safeguards

- Export is an explicit Zach-approved action; no background bulk export.
- Default-deny secrets, credentials, session cookies, browser profiles, private keys, caches, and unrelated personal data.
- Produce an exclusion report so omission is visible rather than silently ignored.
- Verify each file digest and manifest signature before import.
- Import into a staging namespace; validate schema, size, path traversal, duplicate IDs, and provenance before a separately approved commit.
- Preserve original source/provider metadata and timestamps. Never claim that a provider's export is complete unless independently checked.
- Keep the original export immutable; migrations create a new bundle with parent-bundle digest and transformation report.

### Provider migration

- **ChatGPT:** use the provider's supported account-data export or user-selected manual exports. Normalize user-owned conversations/files into the canonical schema. Preserve source IDs and timestamps when supplied; mark missing fields as unknown. Do not scrape private endpoints, bypass access controls, or assume all product state is exportable.
- **Muse:** use Muse's supported export or owner-authorized files/API. If no supported export exists, migrate only user-supplied or otherwise authorized content. Record gaps; do not infer hidden state or claim complete parity.
- **Other providers:** implement a thin import/export adapter around the canonical schema. The adapter cannot change owner policy or retain data after the approved migration window.
- **Exit test:** the canonical bundle must be readable and verifiable with repository-independent scripts and documented open formats.

## 6. Offline degradation contract

| Dependency lost | Required behavior | Forbidden behavior |
|---|---|---|
| Internet | Local UI, local models, local files, local ledger continue | Cloud fallback or hidden telemetry |
| Ollama | Try another eligible local backend; otherwise queue/abstain | Treat configured endpoint as healthy |
| llama.cpp | Try another eligible local backend; otherwise queue/abstain | Auto-select remote model |
| ChatGPT | Core runtime and canonical records remain usable | Require chatgpt.com for identity or state |
| Named independent technical reviewer | Verification status becomes PENDING; work remains staged | Self-certify verification |
| Owner signing key | Read-only mode; no new owner-signed release/export | Mint replacement key automatically |
| Endpoint registry | Local safe baseline only; remote routes disabled | Reconstruct trust from cached endpoint history |
| Browser extensions/SW | Host firewall remains authoritative; report degraded browser layer | Claim telemetry blocked solely by a Service Worker |

Queued tasks are durable, idempotency-keyed, bounded by storage quotas, and replayed only after policy revalidation. Expired grants are not revived on reconnect.

## 7. Browser and network telemetry controls

The egress stack is layered; no single browser feature is represented as a universal telemetry blocker.

1. **Gatekeeper:** local egress policy enforcement at the host/network boundary. Default deny for unknown destinations; explicit allow rules are narrow by process, destination, port, purpose, and expiry. Log decision metadata locally without logging payloads or secrets.
2. **uBlock Origin:** browser content/network filtering for supported browsers. Use maintained filter lists plus a versioned HeavenzFire ruleset. Pin the configuration version and test rule coverage. It is defense-in-depth, not the host firewall.
3. **Owned Service Worker:** controls requests made by the HeavenzFire web application within its origin and scope; provides offline app-shell behavior and local cache policy. It cannot intercept arbitrary browser internals, all cross-origin traffic, other tabs, or OS telemetry.
4. **Host firewall / DNS policy:** final egress enforcement. Deny unapproved outbound traffic, including browser and runtime processes, except explicitly approved destinations. Where DNS is used, enforce resolver policy and defend against alternate resolvers/DoH according to the host threat model.
5. **Verification:** packet capture or firewall counters from a controlled test environment must demonstrate that known canary destinations are blocked and approved local operations still work.

The product promise is **no unauthorized telemetry egress from the controlled HeavenzFire runtime**, not a claim that every operating-system or browser vendor component can be silenced by uBlock or a Service Worker. OS-level traffic outside the managed boundary must be separately audited.

## 8. Fractal governance contract

| Scope | Responsibility | Inherited invariants |
|---|---|---|
| Quantum | Atomic decision / evidence event | Identity, provenance, no hidden egress |
| Nano | Single capability / sensor / adapter | Least privilege, bounded inputs |
| Micro | Worker or process | Local-first, scoped credentials, audit |
| Cell | Coordinated worker group | Quorum, dissent retention, budget ceiling |
| Macro | Whole HeavenzFire deployment | Zach authority, portability, offline survival |

A child may request more capability but cannot grant it. Parent policy can deny or narrow. Every consequential action carries a traceable chain: owner policy → parent grant → child grant → request digest → decision → result evidence. Dissent and denied actions remain visible in the ledger.

## 9. Integration with current CIL primitives

This specification extends the existing `capability_independence` package:
- `runtime.py` supplies measured loopback discovery and local Ollama/llama.cpp inventory.
- `models.py` supplies deterministic capability-aware routing and raises when no eligible backend exists.
- `registry.py` and `worker_gate.py` supply fail-closed tool grants composed with the autonomy ternary gate.
- `ledger.py` supplies a tamper-evident local evidence chain.

These are useful primitives, not a complete independence layer. The present router does not itself perform inference, key custody, provider export, host firewall enforcement, browser-wide telemetry blocking, or production endpoint authentication. Those remain separate implementation and verification gates.

## 10. Release gates

- **G0 — Specification:** architecture, threat model, data classification, and acceptance tests reviewed.
- **G1 — Local runtime:** Ollama/llama.cpp measured discovery, deterministic routing, offline queue, resource limits.
- **G2 — Identity:** owner key generation/custody/rotation/revocation; no secrets in repository or logs.
- **G3 — Portability:** deterministic export, digest/signature verification, round-trip import, migration gap report.
- **G4 — Egress:** host Gatekeeper policy, uBlock rules, owned SW scope, packet-level negative tests.
- **G5 — Fractal integration:** policy inheritance, non-escalation, quorum/dissent evidence, bounded replay.
- **G6 — Independent verification:** a named independent technical reviewer reports PASS/FAIL/PENDING with test commit and evidence digests; advisory personas cannot certify their own outputs.
- **G7 — Owner release:** Zach explicitly approves. Until then, status remains HOLD.

No release gate is implied to have passed by the presence of this document.
