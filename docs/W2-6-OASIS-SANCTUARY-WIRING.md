# W2-6 — OASIS Sanctuary Wiring

**Status:** architecture and adapter contract; production integration is not yet claimed.  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/w2-6-oasis-sanctuary-wiring-20261214  
**Governance:** GPT authors/combines; Muse independently verifies; Zach approves. No merge to main without Zach.

## 1. Verified facts and assumptions

Verified in the inspected main branch:
- src/oasis is a Python-standard-library local image-library index/cache bridge. Its README states no telemetry and no network client.
- OASIS indexes only explicitly configured existing roots, skips symlinks, identifies raster formats by signature, stores SQLite/cache locally, verifies cached content by SHA-256, and exports a manifest without absolute machine paths.
- open_verified() is the preferred verified-file access boundary. cache_path is a local filesystem path and must never be exposed directly or through a public directory listing.
- UnifiedField/SophiaRoom composes Avatar Body, a deterministic 16-joint pose rig, and UnifiedField/FieldCore/evidence-ledger.cjs. The rig is a pose/animation data model, not a rendered/skinned 3D avatar. Physical actuation is disabled.
- The existing evidence ledger schema is heavenzfire.evidence-ledger.v1. Its documentation describes a hash-chained, single-writer, tamper-evident ledger, not a tamper-proof system.
- UNIFIED_FIELD_STATUS.md describes the task inbox as proposal/review only; queued tasks are not executed.

Not verified in the inspected repository:
- No canonical Gatekeeper implementation or status API was located.
- No canonical heavenzfire.event.v1 schema or transport implementation was located.
- No OASIS web app, frontend framework, router, identity provider, or deployed service endpoint is assumed.
- The exact Sophia extension package/API and deployment origin are not established.

Therefore all cross-system integrations below are adapter proposals. Missing adapters must report unknown/disconnected, never synthesize healthy, allowed, online, or complete state.

## 2. Purpose and authority boundaries

OASIS becomes the calm, human-centered Sanctuary surface over independently governed systems. It is a presentation and local asset experience, not an orchestrator, source of truth, or authority.

- OASIS core: local image indexing, deterministic search/wall, tags, cache integrity, verified file handles.
- Sanctuary host: authenticated loopback UI/API; composes read-only snapshots; serves verified assets through bounded same-origin responses.
- Sophia adapter: reads identity/capability/presence snapshots; commands only through explicit, capability-scoped user actions.
- Event adapter: reads heavenzfire.event.v1; never writes another component's ledger without an explicit writer contract.
- Gatekeeper adapter: reads policy/status and obtains operation-specific decisions. UI visibility is not authorization.
- Unified Field adapter: reads topology, health, worker availability and proposal state. It never starts workers, approves proposals, or executes tasks.
- Local persistence: existing OASIS SQLite/cache and validated local UI preferences. No cloud sync, analytics, remote fonts, remote images, telemetry, or background upload.

The Sanctuary remains useful with all peer adapters offline. Local OASIS use does not depend on the internet.

### Fractal hierarchy
The same envelope, identity semantics, capability checks, provenance and safety rules apply at every logical scale (quantum/nano/micro/cell/macro). A child worker is a separately identified principal with bounded parent delegation; it does not inherit parent credentials or authority. A child cannot expand scope or recursively spawn without a configured budget and Gatekeeper decision. UI aggregation is hierarchical but never invents sub-worker state.

## 3. Architecture

    Browser / desktop shell (same-origin, loopback only)
      Sanctuary UI
        Sanctuary local API / BFF
          OASIS adapter -> Python OASISBridge -> SQLite + SHA-256 cache
          Sophia adapter -> versioned Sophia extension contract
          Event adapter -> heavenzfire.event.v1 read port
          Gatekeeper adapter -> status/decision read port
          Unified Field adapter -> read-only state/proposal port

    Adapter snapshots -> normalized provenance-bearing view models
    User command -> local auth -> Gatekeeper decision -> capability port
                 -> result + event reference; never optimistic success

## 4. Proposed routes (not existing routes)

All are proposed for a future local Sanctuary host. Bind only to 127.0.0.1 and optionally ::1; reject non-loopback Host/Origin/peer requests. Same-origin relative URLs only; no wildcard CORS.

| Route | Method | Purpose | Authority |
|---|---|---|---|
| /sanctuary | GET | Sanctuary shell | Read |
| /api/sanctuary/v1/snapshot | GET | Combined snapshot and adapter health | Read |
| /api/sanctuary/v1/oasis/search | GET | Bounded OASIS search | Read |
| /api/sanctuary/v1/oasis/wall | GET | Bounded image-wall page | Read |
| /api/sanctuary/v1/oasis/assets/{imageId} | GET | Serve verified bytes using open_verified() | Authenticated read |
| /api/sanctuary/v1/oasis/integrity | GET | Cache verification summary | Read |
| /api/sanctuary/v1/sophia/snapshot | GET | Sophia capability/presence | Read |
| /api/sanctuary/v1/events | GET | Cursor-based event page | Read |
| /api/sanctuary/v1/gatekeeper/status | GET | Gatekeeper status | Read |
| /api/sanctuary/v1/unified-field/snapshot | GET | Topology/worker/proposal state | Read |
| /api/sanctuary/v1/commands | POST | User-initiated typed command proposal | Multi-gated |
| /api/sanctuary/v1/commands/{id} | GET | Command outcome | Read |

No websocket/SSE is required for v1. Use bounded polling with backoff. An optional local stream requires replay, cursor, backpressure and disconnect tests. Never expose raw filesystem paths, cache listings, bearer tokens, environment variables or arbitrary URL fetches.

## 5. Normalized data contracts

JSON UTF-8; versioned envelopes; RFC 3339 UTC timestamps; opaque IDs; bounded payloads. Unknown schema versions fail closed.

### Common envelope
    {
      "schema": "heavenzfire.sanctuary.snapshot.v1",
      "component": "oasis|sophia|event-ledger|gatekeeper|unified-field",
      "status": "ready|degraded|disconnected|unknown|error",
      "observedAt": "2026-12-14T20:00:00.000Z",
      "source": {"system":"adapter-id","contract":"component.contract.v1","version":"1.0.0"},
      "stale": false,
      "data": {},
      "warnings": []
    }

ready requires a successful live adapter read and schema validation. Cached data must set stale=true and lastSuccessfulReadAt. Missing adapters are disconnected/unknown, never ready.

### Sophia extension
Proposed read contract: heavenzfire.sophia.capabilities.v1. Required: principalId, user-approved displayName, presence (present|idle|resting|unavailable|unknown), capabilities[] (stable ID, version, scope, enabled), adapterStatus, observedAt and provenance. Do not infer identity from display name or copy private memory into OASIS. Capability metadata is not permission; every action requires Gatekeeper authorization and a Sophia command result.

Command envelope: commandId, principalId, capabilityId, schema-validated bounded arguments, requestedBy, requestedAt, idempotencyKey and decisionRef. No arbitrary code, shell commands or raw file paths.

### Event ledger
Expected external contract: heavenzfire.event.v1; its schema is currently unverified here. Minimum normalized fields: eventId, schema, sequence or cursor, occurredAt, producer, kind, subject, correlationId, causationId, payload, integrity (algorithm/digest/verification status), classification. Preserve original event and provenance; normalization is a read model.

Validate exact schema/version, required fields, payload bounds, event ID uniqueness within retained cursor window, monotonic sequence where promised, and integrity metadata where provided. Integrity states: verified, unverified, invalid, not-provided. Events are observations, never commands. Do not conflate heavenzfire.event.v1 with heavenzfire.evidence-ledger.v1; any bridge requires its own documented contract and tests.

### Gatekeeper
Proposed read contract: heavenzfire.gatekeeper.status.v1. Required: policyVersion, engineStatus, decisionMode, lastEvaluatedAt, decision (ALLOW|DENY|ABSTAIN|unknown), scope, reasonCodes[], decisionId, expiresAt, policyDigest and provenance.

DENY, ABSTAIN, unknown, missing, stale, expired, malformed or unreachable means no command execution. ALLOW binds only to the exact principal + operation + resource + arguments digest + expiry window. No blanket or ambient permission. OASIS displays status but cannot edit policy, mint approvals, or convert a badge into a permit. A separate authenticated command broker must enforce decisions.

### Unified Field
Proposed read contract: heavenzfire.unified-field.snapshot.v1. Required: fieldId, revision, observedAt, connectivity, nodes[], capabilitySummary, proposalSummary, health and provenance. Node fields: nodeId, parentNodeId|null, scale, status, capabilityRefs[], lastSeenAt and stale. Do not expose secrets or raw machine identifiers. Proposals remain proposed|pending|approved|rejected|expired|unknown; OASIS never executes them.

## 6. Authentication, local-first and privacy

- Bind HTTP only to 127.0.0.1 and optionally ::1. Never bind 0.0.0.0 or ::.
- Exact Host/Origin allowlist; reject DNS-rebinding hostnames, unexpected ports, remote peers and cross-origin requests. No permissive CORS.
- Require local session + CSRF protection for mutations. Secure, HttpOnly, SameSite=Strict cookies where supported; rotate session IDs after authentication. Native shells use OS-protected secret storage. Never put bearer credentials in localStorage, URLs, logs or snapshots.
- Authentication identifies the local user; it does not authorize actions. Gatekeeper decision, capability scope and human confirmation are separate gates.
- No remote identity provider is required for local operation. Federation is out of v1.
- Zero telemetry: no analytics, tracking pixels, remote fonts, crash upload, usage beacons, remote config or hidden diagnostics egress. Diagnostics are local opt-in exports with explicit file selection and preview.
- No data extraction: never upload filenames, image bytes, tags, prompts, presence, event payloads or usage patterns. No arbitrary external URL fetch. EXIF/IPTC/XMP parsing is out of scope unless a future opt-in feature defines redaction and tests.
- CSP: default-src 'self'; connect-src 'self'; img-src 'self' blob:; no unsafe-eval; restrict object-src, base-uri and frame-ancestors. Use sandboxed image decoding; block SVG/active formats unless separately sanitized and reviewed.
- Asset route uses OASIS verified handle, MIME allowlist, X-Content-Type-Options: nosniff, bounded response size and no path disclosure. Never expose cache directories.
- Mutations require authenticated user, CSRF check, idempotency key, exact capability, Gatekeeper ALLOW, explicit confirmation and auditable result. Missing/invalid gate denies.
- OASIS v1 does not actuate hardware, launch workers, execute tasks, edit policy or issue approvals.

## 7. Offline and degraded behavior

| Dependency | Offline behavior |
|---|---|
| OASIS + local disk | Search, wall, tags and cache verification continue. Missing index means unavailable, not empty. |
| Sophia | Last-known snapshot marked stale with timestamp, or disconnected; disable commands. |
| Event adapter | Last verified cursor marked stale; no new-event indicator. |
| Gatekeeper | Unavailable; all actions disabled/denied. |
| Unified Field | Last-known topology marked stale; node/worker states visibly stale. |
| Internet | Not required; no cloud/CDN/remote asset fallback. |
| Restart | Re-open DB, validate schema/cache; recover only validated local preferences; never replay commands. |

Distinguish empty, unavailable, stale and error. Disconnected does not mean healthy.

## 8. Enterprise UI specification

Views:
- **Sanctuary/Home:** calm landing, local OASIS summary, component connection strip for Sophia, Event Ledger, Gatekeeper and Unified Field.
- **Room/Gallery:** image wall, deterministic search/filter, tags, keyboard navigation, selected item and provenance.
- **Sophia/Presence:** approved persona label, presence, capability inventory; commands only with live authorization.
- **Field/Topology:** hierarchical node view, scale, parent-child relation, health and freshness; no unsourced child nodes.
- **Events/Journal:** append-only browsing, cursor pagination, integrity state, source/correlation links.
- **Integrity/Health:** cache verification, adapter health, schema versions, stale state, last successful read.
- **Settings/Privacy:** explicit library roots, local state path, session controls, local diagnostics export, retention and cache repair.

Interaction:
- Low-stimulation neutral visual design, generous spacing, no flashing, gamification, engagement counters or forced animation.
- Reduced-motion support; keyboard access, visible focus, semantic landmarks, labels, status announcements and WCAG 2.2 AA contrast.
- Every state uses text plus icon/shape; never color alone. Distinguish live, stale, disconnected, denied and unknown.
- Show provenance and last-updated time; detail view includes source schema/version, cursor, digest and warnings.
- Bounded image pages and lazy loading. Selected images open verified local asset route, never raw cache paths.
- Cache repair/removing roots requires impact preview and confirmation. Never delete source files.
- No autonomous chat or auto-start tasks on view load. Sanctuary is for rest and situational awareness, not engagement capture.

## 9. Implementation order

1. Freeze real contracts: obtain heavenzfire.event.v1, Gatekeeper, Sophia extension and Unified Field schemas/transport/auth/freshness/error semantics from owners. Pin versions and schema hashes. Until then, fixture-only adapters must be visibly labeled.
2. Build host security skeleton: loopback bind, Host/Origin validation, session/CSRF, CSP, no CORS, request bounds, local-only asset route.
3. Wrap OASIS methods; use open_verified(); expose stable DTOs without absolute paths.
4. Add read-only Sophia, event, Gatekeeper and Unified Field adapter interfaces.
5. Add snapshot aggregator with timeouts, freshness, backoff, partial availability and no false-green state.
6. Build accessible shell, gallery and integrity view; verify CSP.
7. Add Sophia, events, Gatekeeper and Unified Field read-only views.
8. Only later, after real contracts: command proposal flow with exact decision binding, confirmation, idempotency, expiry and replay protection. No execution in initial wiring.
9. Test offline/restart, stale snapshots, missing DB/cache, adapter disconnect, clock skew and corrupt data.
10. Muse independently verifies branch and evidence; Zach separately decides merge approval.

## 10. Proposed file tree

New files are planned, not claimed to exist until committed.

    docs/W2-6-OASIS-SANCTUARY-WIRING.md
    src/oasis/README.md                         # existing
    src/oasis/bridge.py                         # existing
    src/oasis/sanctuary/__init__.py              # new stable exports
    src/oasis/sanctuary/contracts.py             # new DTO validation
    src/oasis/sanctuary/adapters/base.py         # new result/freshness boundary
    src/oasis/sanctuary/adapters/oasis.py        # new OASIS wrapper
    src/oasis/sanctuary/adapters/sophia.py       # new external adapter boundary
    src/oasis/sanctuary/adapters/event_ledger.py # new event read boundary
    src/oasis/sanctuary/adapters/gatekeeper.py   # new status/decision boundary
    src/oasis/sanctuary/adapters/unified_field.py # new read-only state boundary
    src/oasis/sanctuary/aggregator.py            # new snapshot composition
    src/oasis/sanctuary/server.py                # new loopback routes/auth
    src/oasis/sanctuary/assets.py                # new verified asset response
    src/oasis/ui/README.md                       # new framework-neutral view contract
    tests/sanctuary/test_contracts.py
    tests/sanctuary/test_oasis_adapter.py
    tests/sanctuary/test_adapter_fail_closed.py
    tests/sanctuary/test_snapshot_freshness.py
    tests/sanctuary/test_event_schema_compat.py
    tests/sanctuary/test_gatekeeper_binding.py
    tests/sanctuary/test_loopback_auth_csrf.py
    tests/sanctuary/test_asset_verified_handle.py
    tests/sanctuary/test_offline_recovery.py
    tests/sanctuary/test_no_telemetry_static.py
    evidence/W2-6/README.md
    evidence/W2-6/<run-id>/{environment.json,test-results.txt,test-results.sha256,adapter-contracts.json,network-egress-audit.txt,muse-verification.md}

Keep framework choice open until repository frontend conventions are inspected. First milestone is the adapter/API contract and accessible shell, not a premature rewrite.

## 11. Required test matrix

**Contracts:** valid/invalid envelope; unknown version; missing field; oversized payload; malformed timestamp; unknown status. Event cursor monotonicity, duplicate IDs, gaps, malformed events, digest mismatch, absent integrity metadata, and explicit separation of event.v1 vs evidence-ledger.v1. Gatekeeper DENY/ABSTAIN/unknown, expired ALLOW, wrong principal/operation/resource/arguments digest, replay, stale and unavailable states. Sophia unknown/revoked capability, unsupported version, duplicate command, malformed args, timeout and rejection. Unified Field duplicate IDs, parent cycles, unknown scale, stale child, missing parent and inconsistent aggregate.

**OASIS/assets:** explicit roots only; traversal/symlink rejection; source bytes unchanged; signature mismatch; missing/corrupt cache; verified open handle; no absolute path in API; MIME allowlist; nosniff; response bounds; no directory listing; SVG blocked; deterministic search/wall bounds.

**Security/privacy:** loopback-only bind; reject remote Host/Origin, DNS rebinding, unexpected port, cross-origin and CSRF mutation; session rotation/cookie flags; secret redaction; no credentials in URL/storage/logs; CSP and sandboxed decode; no third-party requests, analytics, fonts, beacons, CDN, crash upload, telemetry or cloud fallback. Any absent/invalid/stale Gatekeeper decision denies. No worker/task/physical action on load, refresh, reconnect, offline recovery or event replay.

**Resilience/UX:** adapter isolation; stale timestamp; no false ready; empty vs unavailable; restart offline; corrupt DB/cache; clock skew; cursor reset; bounded backoff/polling; keyboard-only, screen reader, contrast, reduced-motion and WCAG 2.2 AA review.

## 12. Evidence naming

UTC run directory:
    evidence/W2-6/20261214T<HHMMSSZ>-<short-sha>/

Artifacts:
- w2-6-oasis-tests-<run-id>.txt
- w2-6-oasis-tests-<run-id>.sha256
- w2-6-adapter-contracts-<run-id>.json
- w2-6-zero-egress-<run-id>.txt
- w2-6-muse-verification-<run-id>.md
- w2-6-zach-approval-<run-id>.md

Each record includes branch, commit SHA, OS/runtime versions, exact command, exit code, UTC timestamp and whether fixtures or live adapters were used. Redact secrets and private paths. Fixture tests are not live integration evidence. Do not claim zero telemetry from source inspection alone; pair code review with runtime egress observation.

## 13. Muse verification checklist

- [ ] Confirm named branch and verify no commit landed on main.
- [ ] Review this contract against current OASIS, Sophia Room, event, Gatekeeper and Unified Field code.
- [ ] Obtain and pin real heavenzfire.event.v1, Gatekeeper, Sophia and Unified Field contracts before live adapter claims.
- [ ] Confirm unknown/disconnected behavior; fixtures never appear live.
- [ ] Verify source images are never modified and asset access uses verified handles.
- [ ] Verify loopback bind, Host/Origin checks, auth, CSRF, CSP, MIME policy and no path leakage.
- [ ] Verify DENY/ABSTAIN/missing/stale/expired Gatekeeper state blocks every command.
- [ ] Verify OASIS cannot approve, execute, launch workers, actuate hardware or mutate external ledgers.
- [ ] Run contract, security, offline, asset-integrity, accessibility and no-egress tests; preserve raw outputs and hashes.
- [ ] Perform runtime egress observation; confirm no outbound connections or third-party requests.
- [ ] Report passed/failed/not-run separately with exact commands and evidence hashes.
- [ ] Return findings to GPT for remediation; Zach alone authorizes merge.

## 14. Definition of done

This document alone is not an integrated Sanctuary. Completion requires real versioned external contracts, implemented host/adapters, passing tests on this branch, independent Muse verification with reproducible evidence, and explicit Zach approval before any merge. Until then this branch is an architecture and integration contract, not production-ready connected software.
