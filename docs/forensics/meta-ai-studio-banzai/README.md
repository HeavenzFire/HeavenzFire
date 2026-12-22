# Meta / Instagram AI Studio Banzai telemetry audit

**Status:** Branch-only dossier and read-only capture aids.  
**Baseline provenance:** User-pasted observations dated 2026-12-22; not independently reproduced in this repository.  
**Scope:** The user's own signed-in browser session, ordinary DevTools-visible evidence only.  
**Safety:** No credential extraction, decryption bypass, circumvention, request replay, account mutation, external upload, or automated transmission.

## Baseline boundary

The following are carried forward as USER-REPORTED, not independently verified here:

- A POST to /ajax/bz was observed.
- ds_user_id was reportedly present in that request's headers.
- Local-storage names reportedly included banzai:last_storage_flush, signal_flush_timestamp, and mutex_banzai.
- 1,056 script elements were reportedly counted.
- No Google-owned hostname was reportedly detected in that particular session.
- Project Mercury continuity remains UNKNOWN.

No HAR, sanitized request record, source file, browser export, or reproducibility log accompanied this coding task. This branch adds a protocol and capture helper; it does not upgrade the baseline claims.

## A. Claimed vs measured

| Claim | Claimed status | Actually measured in baseline available to this audit | Evidence artifact still needed | Defensible wording |
|---|---|---|---|---|
| /ajax/bz carries account-linked telemetry | REPRODUCED in pasted report | User reports a POST and ds_user_id in its headers; no request artifact available here | Sanitized DevTools request record showing host, path, method, request-header name and cookie-name presence only; no cookie value | “The user reports that an observed /ajax/bz request included the ds_user_id cookie.” Upgrade only after a preserved sanitized request capture. |
| Banzai client state exists | VERIFIED in pasted report | Names banzai:last_storage_flush and mutex_banzai reported in localStorage | Timestamped key-name inventory and origin scope | “The examined session reportedly contained Banzai-named local-storage keys.” |
| signal_flush_timestamp tracks telemetry flushes | VERIFIED in pasted report | Key presence reported; semantics not measured | Source provenance: definition, read, write, trigger, and network call-site evidence | “A key with this name was present; its semantics remain unverified.” |
| 1,056 scripts active | VERIFIED in pasted report | 1,056 script tags reportedly counted; execution not measured | Exact counting method, DOM snapshot, performance resource inventory, browser/version/time | “The user reports counting 1,056 script elements.” Do not call these 1,056 executing scripts. |
| No Google hostnames detected | VERIFIED zero-finding in pasted report | User reports no Google hostnames in one session; capture completeness unknown | Full-session Network export including frames, redirects, workers, and all resource types; exact test window | “No Google-owned hostname was reportedly observed in the examined session.” This is session-bounded only. |
| No Service Workers | VERIFIED zero-finding in pasted report | User reports none registered; registration scope/profile evidence unavailable | Origin and scope inventory, active/waiting/installing state, timestamp, profile and browser version | “No Service Worker registrations were reported for the examined origin/profile.” Does not rule out other workers or background mechanisms. |
| Small local/session storage proves ephemeral telemetry | VERIFIED in pasted report | Byte counts were reported, but measurement method and storage coverage are unknown | Key inventory across localStorage, sessionStorage, IndexedDB, Cache Storage; distinguish memory and server retention | “Reported Web Storage usage was small.” No conclusion about total collection or retention. |
| Flush-on-trigger / near-real-time transmission | REPRODUCED in pasted report | One reported request timing (149 ms) and timestamp key; no trigger-correlated series | Repeated controlled interaction/load captures with request start times, endpoint counts, and payload field-name sets | “One request reportedly completed with the stated timing.” It does not prove trigger semantics or flush frequency. |
| Google receives AI Studio data | UNKNOWN | No Google hostname reportedly observed in one session | Separate, complete destination audit and applicable disclosure evidence | “No Google-hosted request was reported in that session; broader transfer remains unknown.” |
| Current telemetry is continuous with Project Mercury | UNKNOWN | No technical bridge measured | Primary documents linking current event schemas/code to historical research variables and purposes | “Continuity is unknown; similarity of capability is not evidence of continuity.” |
| Telemetry feeds advertising profiles or emotional targeting | INFERRED / UNKNOWN | No field-to-ad-system or decision-path evidence supplied | Data lineage, documented use, controlled evidence, or authoritative disclosure | “Ad linkage and emotional targeting through this endpoint have not been established.” |

## B. Read-only capture protocol

### B1. Payload field names only

Use the DevTools Network panel in the user's own signed-in session. Select the observed request and inspect the visible Payload tab. Do not export or paste raw values, headers, cookies, tokens, or private content into a third-party service.

The companion tools/forensics/meta-ai-studio-capture.js exposes window.__guardianAudit.inventoryPayloadFields(payload). Manually provide a parsed object that is already visible to you in DevTools. The helper emits only JSON paths and broad value types; it never serializes primitive values. For multipart forms, record visible field names manually or pass a locally parsed object. Do not copy raw multipart values into the console.

Field-name inventory is descriptive, not semantic. A field named “emotion,” for example, does not establish a psychological classification without schema documentation and validated meaning.

### B2. Script provenance for signal_flush_timestamp

1. In DevTools Sources, use global search for the exact literal signal_flush_timestamp.
2. Record each matching script's displayed URL, host, and line number. Remove query strings and fragments from URLs before recording.
3. Inspect surrounding source locally. Classify each occurrence as:
   - STRING_ONLY: literal appears, with no demonstrated operation.
   - DEFINE: code creates or initializes the key/property.
   - READ: code reads the key/property (for example, getItem, property access, or a wrapper call).
   - WRITE: code writes or updates it (for example, setItem, assignment, or a wrapper call).
   - DELETE: code removes it.
   - CALL_PATH: call-site evidence connects the operation to a trigger or request builder.
4. Record line number and a short analyst-authored explanation, not source excerpts containing values or secrets.
5. Use the helper's classifySourceText(url, sourceText) only on source text legitimately visible in DevTools. It returns matching line numbers and heuristic categories, not source lines. Manually verify every classification.

A literal occurrence is not proof of a definition, read, write, or transmission. Minified code, wrappers, aliases, dynamic property names, and source maps can defeat simple text matching. Treat the helper as a triage aid, not a parser or proof engine.

### B3. Global Privacy Control (GPC) A/B comparison

**Purpose:** Test whether observable client-side behavior differs when the browser's GPC signal is enabled versus disabled. Do not change account settings, permissions, or consent choices as part of the experiment.

- Use the browser's own GPC control or a browser profile configured for the test. Record navigator.globalPrivacyControl as observed by the page in each run.
- Keep browser version, OS, region, account state, page, network conditions, extensions, and interaction script as stable as practical.
- Use fresh, equivalent browser profiles or clear only test-profile site state when appropriate. Do not clear or mutate the user's primary account/session as part of this protocol.
- Run at least 5 paired comparisons (10 runs total). Counterbalance order: alternate GPC-off/GPC-on and GPC-on/GPC-off pairs to reduce time/order effects.
- For each run, record initial navigation and a predeclared, identical set of ordinary UI interactions. Do not automate interactions that submit messages or change account data.
- Capture: request counts by sanitized host/path/method/resource type; /ajax/bz count and timing; visible payload field-name sets; storage key-name presence; script URL inventory; GPC signal; timestamp; and deviations.
- Compare field-name sets as sets, not values. Never compare or retain cookie/token values. Keep each run's sanitized record local.
- Repeat a pair if the page fails to load, authentication state changes, a challenge appears, or capture coverage differs; log the exclusion rather than silently discarding it.

**Confounders:** personalization and experiment assignment; changing server-side configuration; cache state; service-worker or worker lifecycle; login/session age; geographic routing; consent banner state; extensions; browser privacy protections; ad blockers; network/CDN variation; feature flags; asynchronous timing; and incomplete capture.

**What a difference could establish:** A repeatable difference in observed requests, field-name sets, key presence, or timing under the tested conditions, consistent across paired runs.

**What it would not establish:** That GPC caused the difference without controlling confounders; that omitted fields were never collected elsewhere; that Meta honored a legal opt-out obligation; that data was or was not retained server-side; or that Mercury/emotional targeting is connected.

**Null result:** No observed difference under this protocol is not proof that GPC has no effect in other sessions, regions, features, or server-side processing paths.

## C. Decision rules and unknowns

### Upgrade rules

- **Account-linked request:** Upgrade from USER-REPORTED only when a preserved sanitized request record shows the ds_user_id cookie name on the specific /ajax/bz request. Report presence, not the identifier value.
- **Payload schema:** Upgrade only for field names visibly present in the request payload, with capture timestamp and request association. Do not infer meaning from names alone.
- **Storage semantics:** Upgrade only when source evidence demonstrates the key's actual read/write/initialization operations. To claim telemetry linkage, additionally trace the operation into a request builder or event queue without exposing values.
- **Script provenance:** A script URL plus exact line and operation classification is required. String-only matches do not count as read/write evidence.
- **Google zero-finding:** Keep session-bounded. A complete inventory can strengthen the statement for that capture window, never prove universal absence.
- **GPC effect:** Upgrade to “observed difference under tested conditions” only if the predeclared metric differs consistently across paired runs and local run records support it. Do not infer legal compliance or server-side behavior.
- **Mercury continuity:** Remains UNKNOWN unless primary evidence explicitly bridges current event names/schema/code/data lineage to historical research. Shared terminology or technical capability is insufficient.

### Downgrade rules

- If a request capture omits headers or payload, mark the corresponding field as NOT CAPTURED, not absent.
- If Network capture coverage is incomplete, withdraw any broad “no Google requests” statement and report only the visible subset.
- If a key occurs only as a string or dead/unreachable code, downgrade any claim that it is actively read or written.
- If results vary across paired GPC runs, report heterogeneity and investigate confounders; do not select only confirming runs.
- If the 1,056 count is a DOM tag count, retain “script elements,” not “active scripts” or “tracking modules.”

### Explicit unknowns

- Actual /ajax/bz payload field names and values (values intentionally out of scope).
- Whether the reported account cookie accompanied the exact request.
- Whether signal_flush_timestamp is defined, read, written, or tied to a network event in the current build.
- Complete request destinations and any Google-hosted transfers outside the reported session.
- Dedicated/shared worker use and non-Service-Worker background mechanisms.
- In-memory buffering, IndexedDB/Cache Storage use, server-side retention, and downstream recipients.
- Whether GPC changes observed behavior in this environment.
- Advertising-profile linkage, emotional-state inference, and Project Mercury continuity.

## Evidence handling

- Keep original browser artifacts local. Create sanitized derivatives; do not overwrite originals.
- Do not place HAR files, request bodies, cookies, account identifiers, tokens, or user content in this repository.
- For each sanitized artifact, record SHA-256, capture time (UTC), browser/version, origin, test condition, and redaction method.
- Store only field names, types, sanitized endpoint metadata, counts, timings, and analyst notes in the dossier.
- Mark every result as USER-REPORTED, OBSERVED, REPRODUCED, INFERRED, or UNKNOWN, with artifact references.
- This branch contains protocol/code only. It is not a finding that Meta committed wrongdoing or that any historical program is connected.

## Branch record

- Repository: HeavenzFire/HeavenzFire
- Branch: feat/meta-ai-studio-banzai-audit-20261222
- Base commit: 55f2c15582b3b06bbfaadf159e131ab94cfbbd7d
- Main was not modified. No merge or publication action was taken.
