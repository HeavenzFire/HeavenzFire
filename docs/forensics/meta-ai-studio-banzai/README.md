# Meta / Instagram AI Studio Banzai telemetry audit

## Scale and mental-health claims — 2026-12-22

- [Scale and mental-health claims — claimed vs measured (draft)](./SCALE-AND-MENTAL-HEALTH-CLAIMS-DRAFT.md): defines scale denominators and sources; keeps Zachary's 30,000-hour estimate individual and unverified; treats population mental-health statements as research questions; maps the causation ladder. No diagnosis, medical claim, causal finding, or population number is asserted.
- Causation is NOT proved at any rung. Intent counts remain criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN; zero criminality findings; Project Mercury UNKNOWN. No external requests or sends.

**Status:** Main-branch dossier and read-only capture aids; legal-elements supplement and consumer request/regulator materials are DRAFT ONLY.  
**Baseline provenance:** User-pasted observations dated 2026-12-22; not independently reproduced in this repository.  
**Scope:** The user's own signed-in browser session, ordinary DevTools-visible evidence only.  
**Safety:** No credential extraction, decryption bypass, circumvention, request replay, account mutation, external upload, or automated transmission.

## Zachary's “Skeleton of Addiction” framework — 2026-12-22

- [“Skeleton of Addiction” — Zachary's Account Framework (Draft)](./SKELETON-OF-ADDICTION-DRAFT.md): seven-bone claimed-vs-measured summary. The phrase had no prior definition located by repository-scoped search; this is a provisional organizing definition for Zachary to confirm, not a diagnosis or finding.
- All telemetry labels remain user-reported / STILL OPEN unless individually artifacted. Consent/notice comparison remains UNKNOWN; paired GPC runs have not been performed. Harm testimony remains self-report / unsigned. Intent remains unproven: criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN; zero criminality findings; Mercury UNKNOWN.

## Zachary harm-lane supplement — 2026-12-22

- [Zachary's supplemental technical-label and timing claims (draft)](./ZACHARY-HARM-LANE-TECHNICAL-CLAIMS-DRAFT.md): LSD label, jazoest name, mutex context, and 10 ms timing claim. All four are USER-REPORTED / STILL OPEN; no sanitized artifact was supplied for this update. Names/types/counts/timings only; no values or query strings.
- This supplement is harm-lane context only. It does not change intent/elements verdicts: criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN. Project Mercury continuity remains UNKNOWN; no criminality finding.

## Baseline boundary

The following are carried forward as USER-REPORTED, not independently verified here:

- A POST to /ajax/bz was observed.
- ds_user_id was reportedly present in that request's headers.
- Local-storage names reportedly included banzai:last_storage_flush, signal_flush_timestamp, and mutex_banzai.
- 1,056 script elements were reportedly counted.
- No Google-owned hostname was reportedly detected in that particular session.
- Project Mercury continuity remains UNKNOWN.

No HAR, sanitized request record, source file, browser export, or reproducibility log accompanied this coding task. This branch adds a protocol and capture helper; it does not upgrade the baseline claims.

## Baseline update — 2026-12-22 (new observation; exact capture time not supplied)

This update supplements the earlier observation and does not overwrite it. The earlier reported capture timestamp was **2026-12-22 19:24:13 GMT**. The exact timestamp, browser version, profile state, and capture procedure for this new observation were **not supplied**; do not assume it was simultaneous with or directly comparable to the earlier capture.

### Newly reported measurements

| Metric | Earlier observation | New observation | Change | Evidence status |
|---|---:|---:|---:|---|
| Script count | 1,056 | 1,070 | +14 (+1.33%) | USER-REPORTED; counting method and artifact not supplied |
| `/ajax/bz` HTTP status | Not supplied in the earlier baseline | 200 | Newly reported | USER-REPORTED; request record needed |
| `/ajax/bz` displayed size | Not supplied | 1.0 kB | Newly reported | USER-REPORTED; DevTools size column/measurement type not supplied |
| `/ajax/bz` displayed duration | Earlier report described 149 ms TTFB / server timing; measurement label was not consistently established | 150 ms | Approximately similar displayed timing, not a validated like-for-like comparison | USER-REPORTED; timing phase/column not supplied |
| Requests shown | Not supplied | 22 | Newly reported | USER-REPORTED; filter, scope, and completeness unknown |

### Interpretation boundaries

- **HTTP 200:** supports only that the observed request reportedly received a successful HTTP response. It does not establish the semantic meaning of the response, successful downstream processing, retention, or use of the request data.
- **1.0 kB:** retain as “displayed size” until the exact DevTools column is documented. It may represent transferred size, resource size, or another UI measurement. It does not identify payload fields or prove that the request body was 1.0 kB.
- **150 ms:** retain as “displayed request duration” until the timing column and phases are documented. It is not automatically server processing time, TTFB, or evidence of immediate/continuous flushing.
- **22 requests shown:** means 22 entries were visible in the examined Network-panel view, subject to its filters and capture window. It is not proof that only 22 requests occurred or that the full session was captured.
- **1,056 → 1,070 scripts:** a +14 count change (about 1.33%). Without identical counting methods, browser state, page state, and comparable capture artifacts, this is count drift only. It does not establish 14 newly introduced scripts, 14 tracking components, increased telemetry, or a change in collection behavior. Preserve both observations with separate capture metadata.

### Updated defensible wording

“The user reports a later AI Studio observation showing 1,070 script elements (compared with 1,056 in an earlier observation), an `/ajax/bz` request displaying HTTP 200, 1.0 kB, and 150 ms, and 22 requests visible in the Network panel. The exact timestamp and measurement definitions for the later capture were not supplied. These observations do not independently establish request payload contents, event semantics, server-side retention, flush frequency, or advertising use.”

The earlier claims remain bounded as before: account-cookie transmission is USER-REPORTED pending the sanitized request artifact; Banzai key presence and `signal_flush_timestamp` semantics remain distinct; no Google hostnames remains session-bounded; Project Mercury continuity remains **UNKNOWN**.


## A. Claimed vs measured

| Claim | Claimed status | Actually measured in baseline available to this audit | Evidence artifact still needed | Defensible wording |
|---|---|---|---|---|
| /ajax/bz carries account-linked telemetry | REPRODUCED in pasted report | User reports a POST and ds_user_id in its headers; no request artifact available here | Sanitized DevTools request record showing host, path, method, request-header name and cookie-name presence only; no cookie value | “The user reports that an observed /ajax/bz request included the ds_user_id cookie.” Upgrade only after a preserved sanitized request capture. |
| Banzai client state exists | VERIFIED in pasted report | Names banzai:last_storage_flush and mutex_banzai reported in localStorage | Timestamped key-name inventory and origin scope | “The examined session reportedly contained Banzai-named local-storage keys.” |
| signal_flush_timestamp tracks telemetry flushes | VERIFIED in pasted report | Key presence reported; semantics not measured | Source provenance: definition, read, write, trigger, and network call-site evidence | “A key with this name was present; its semantics remain unverified.” |
| Script count / active scripts | VERIFIED in pasted report; later count updated | Earlier 1,056 and later 1,070 reportedly counted; counting method and comparable artifacts unavailable; execution not measured | Timestamped DOM/script inventory, exact counting method, browser/version/page state for both observations | “The user reports counts of 1,056 and later 1,070 script elements.” Do not call these executing scripts or tracking modules; +14 is count drift only. |
| No Google hostnames detected | VERIFIED zero-finding in pasted report | User reports no Google hostnames in one session; capture completeness unknown | Full-session Network export including frames, redirects, workers, and all resource types; exact test window | “No Google-owned hostname was reportedly observed in the examined session.” This is session-bounded only. |
| No Service Workers | VERIFIED zero-finding in pasted report | User reports none registered; registration scope/profile evidence unavailable | Origin and scope inventory, active/waiting/installing state, timestamp, profile and browser version | “No Service Worker registrations were reported for the examined origin/profile.” Does not rule out other workers or background mechanisms. |
| Small local/session storage proves ephemeral telemetry | VERIFIED in pasted report | Byte counts were reported, but measurement method and storage coverage are unknown | Key inventory across localStorage, sessionStorage, IndexedDB, Cache Storage; distinguish memory and server retention | “Reported Web Storage usage was small.” No conclusion about total collection or retention. |
| Flush-on-trigger / near-real-time transmission | REPRODUCED in pasted report | One reported request timing (149 ms) and timestamp key; no trigger-correlated series | Repeated controlled interaction/load captures with request start times, endpoint counts, and payload field-name sets | “One request reportedly completed with the stated timing.” It does not prove trigger semantics or flush frequency. |
| `/ajax/bz` HTTP response | Newly REPORTED | Later observation reportedly showed HTTP 200; no sanitized request/response record supplied | Sanitized DevTools record with status, request association, and response metadata; no response values | “The user reports an HTTP 200 response for the observed request.” Does not establish semantic processing or retention. |
| `/ajax/bz` displayed size | Newly REPORTED | 1.0 kB reportedly displayed; exact DevTools column unknown | Screenshot or sanitized Network metadata identifying the size column (transferred/resource/request size) | “DevTools reportedly displayed 1.0 kB.” Does not establish request-body size unless that specific measurement is documented. |
| `/ajax/bz` displayed duration | Newly REPORTED | 150 ms reportedly displayed; exact timing metric unknown | Sanitized Timing tab or Network duration column with phase labels | “The request reportedly displayed a 150 ms duration.” Does not establish server processing time or flush frequency. |
| Requests visible in Network panel | Newly REPORTED | 22 requests reportedly shown; filter and capture completeness unknown | Network-panel filter state, capture start/end, Preserve log setting, all-resource inventory | “22 request entries were visible in the examined panel view.” Does not establish total session request count. |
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

## Historical branch record (initial audit phase)

- Repository: HeavenzFire/HeavenzFire
- Branch: feat/meta-ai-studio-banzai-audit-20261222
- Base commit: 55f2c15582b3b06bbfaadf159e131ab94cfbbd7d
- At that initial phase, main was not modified. Subsequent explicitly authorized updates were committed directly to main; see the current legal-elements supplement and Git history.


---

## D. Expanded evidence gate — field-name schema (protocol; no artifact yet)

**Status:** PROTOCOL ONLY. No payload schema has been captured or independently reviewed by this repository. The user must perform capture locally in their own session. Do not upload raw HAR, request bodies, cookies, identifiers, tokens, authorization headers, or private chat content.

### D1. Exact capture procedure

1. Record the capture start time in UTC using an RFC 3339 timestamp with timezone (for example, \`2026-12-22T20:00:00Z\`). Record the browser product and full version from the browser's About page or \`chrome://version\`; record OS version, page origin, profile condition (logged-in / fresh unauthenticated profile), and whether Preserve log was enabled.
2. Open DevTools → Network. Enable Preserve log before the controlled navigation. Clear the Network list immediately before the defined capture window; do not clear browser cookies or account state to prepare the primary logged-in run.
3. Navigate to the AI Studio page through ordinary UI. Do not send a message, publish content, alter settings, or perform any action that changes account data. Record the action script and wait intervals exactly.
4. Filter for the endpoint path \`/ajax/bz\`. Select the request that occurred in the defined window. Confirm the request method and content type in DevTools. Record only the endpoint path, method, content-type family, status, and the DevTools measurement label for size/timing. Do not copy header values.
5. In the Payload tab, inspect only the field names and nesting that DevTools visibly presents. For multipart forms, record the form field names and whether each part is text-like or file-like only if visibly identified. For JSON/form objects, record each key path and broad value type. Do not copy or retain any primitive value, sample value, identifier, file name, or private content.
6. Record array nesting as \`[]\`; do not record array contents. For dynamic map keys, replace the key with \`[dynamic-key-redacted]\`. If a key itself appears to contain a token, cookie value, identifier, email, account handle, or other personal data, replace it with \`[sensitive-key-redacted]\`. Keep ordinary schema field names where safe.
7. Record whether a cookie-name header was visibly present on this exact request only as a boolean and, if required for the claim, the cookie name after a manual redaction review. Never copy the Cookie header, cookie values, CSRF token, authorization header, or request header values. If the request-specific header cannot be inspected safely, mark it \`NOT CAPTURED\`.
8. Close or clear the local scratch area after extracting the schema. Build a sanitized JSON or CSV derivative containing only the approved metadata and field-name schema. Do not commit the raw DevTools export or unredacted HAR.
9. Compute SHA-256 over the final sanitized derivative only, after redaction. Record the algorithm, digest, file byte length, and the exact sanitization procedure. Retain the original locally under the user's control; do not send it to this repository or any third party.
10. Independently review the sanitized derivative for values, tokens, cookie values, IDs, dynamic keys, emails, private content, and query strings before treating it as an artifact. A hash proves integrity of that sanitized file after creation; it does not prove capture authenticity or completeness.

### D2. Schema table template

| Artifact ID | Request ordinal | Endpoint path | Method | Payload format | Field path (keys only) | Broad type | Nesting / array marker | Redaction applied | Analyst note |
|---|---:|---|---|---|---|---|---|---|---|
| \`ART-FIELD-001\` | \`[n]\` | \`/ajax/bz\` | \`POST\` | \`[JSON / form / multipart / unknown]\` | \`[root.field[]...]\` | \`[string / number / boolean / null / object / array / file-like / unknown]\` | \`[root / object / array item]\` | \`[none / dynamic-key / sensitive-key]\` | \`[no values]\` |

Use one row per field path. For multipart, one row per visible part name. If the payload is not visible or cannot be parsed without circumventing protections, record \`PAYLOAD NOT CAPTURED\`; do not attempt a bypass.

### D3. Artifact acceptance criteria

A field-schema artifact is **ACCEPTED** only if all items below are present and pass review:

- [ ] Unique artifact ID and capture ordinal.
- [ ] Exact capture timestamp in UTC (RFC 3339).
- [ ] Browser product and full version; OS version; profile condition (logged-in or fresh unauthenticated); page origin.
- [ ] Endpoint path only (\`/ajax/bz\`), method, request content-type family, HTTP status, and request association. No query string, fragment, full URL, or header values.
- [ ] Network capture window start/end and total request entries shown; filter state and Preserve log state.
- [ ] Payload format and field-name/nesting/type table; no values or sample values.
- [ ] Explicit statement that IDs, dynamic keys, tokens, cookies, authorization material, and private content were redacted or not captured.
- [ ] Redaction review record naming categories checked, without reproducing the sensitive material.
- [ ] SHA-256 digest and byte length of the sanitized derivative, computed after redaction.
- [ ] Second-person or independent review of the sanitized derivative where available; otherwise mark single-reviewer limitation.
- [ ] No raw HAR, request/response body, cookies, tokens, IDs, or private content committed to the repository.

**REJECT / HOLD** if the timestamp or browser version is missing; the endpoint/request association is ambiguous; values or sensitive material remain; the file hash is absent; the hash was computed before redaction; or the capture cannot be tied to the user's own session. Rejected artifacts remain local and are not cited as evidence.

**Interpretation rule:** Field names and types establish only the visible schema shape for that request. They do not establish the semantic meaning of a field, whether it represents emotion or identity, how it was derived, how long it is retained, who receives it, or whether it is used for advertising.

---

## E. Expanded provenance protocol — Banzai keys and flush marker

**Target strings:** \`signal_flush_timestamp\`, \`mutex_banzai\`, \`banzai:last_storage_flush\`, and any other Banzai-prefixed key names actually observed in the user's own session. Do not assume all similarly named keys share a purpose.

### E1. Per-occurrence capture record

For every visible source occurrence, create one record with:

| Field | Required value |
|---|---|
| Artifact ID | \`ART-PROV-[sequence]\` |
| Capture timestamp | UTC RFC 3339 |
| Target literal/key | Exact ordinary schema key name only; redact dynamic/sensitive names |
| Script URL | Sanitized URL: scheme + host + path; strip query and fragment; mask identifier-like path segments |
| Script host | Exact hostname as shown in DevTools |
| Source location | Line and column if DevTools provides them; otherwise \`NOT AVAILABLE\` |
| Occurrence class | \`STRING_ONLY\`, \`DEFINE\`, \`READ\`, \`WRITE\`, \`DELETE\`, \`CALL_PATH\`, or \`AMBIGUOUS\` |
| Operation evidence | Analyst-authored description of the visible operation; no values or large source excerpts |
| Initiator | Initiator type and sanitized initiating script URL/path if visible |
| Call stack | \`VISIBLE\` with sanitized frames, or \`NOT AVAILABLE\`; never infer a stack |
| Network relationship | \`NOT SHOWN\`, \`REQUEST BUILDER LINK\`, or \`REQUEST OBSERVED\`, with separate request artifact ID if present |
| Reload/run | Reload ordinal, profile condition, and whether the occurrence recurred |
| Reviewer conclusion | \`CONFIRMED\`, \`HEURISTIC ONLY\`, or \`UNRESOLVED\` |

### E2. Procedure

1. In DevTools Sources, use global search for each target literal separately. Search the exact strings; do not search for or extract credential values.
2. For each match, record the sanitized script URL, host, line, and column if shown. Record whether the source is first-party, third-party, inline, or unknown only when the host/source itself supports that classification.
3. Inspect the smallest surrounding source context locally. Determine whether the occurrence is merely a string, a definition/initialization, a read, a write/update, a delete, or a call path. A key's appearance in a string table, source map, comment, dead code, or unrelated module is \`STRING_ONLY\` or \`AMBIGUOUS\`, not an operation.
4. Trace wrappers and aliases manually where visible. For example, a call to a storage abstraction is not a confirmed write until the wrapper's behavior is visible and the call path is connected to the target key. Do not execute unknown code, override storage APIs, patch the page, bypass protections, or force internal code paths.
5. Record initiator and call stack only when DevTools legitimately displays them during ordinary execution or an ordinary request inspection. Do not manufacture a call stack from guessed source relationships. If pausing or breakpoints materially change timing, note that as a measurement limitation.
6. Repeat the global search and inventory after three ordinary page reloads in the same profile and, if legitimately accessible, in a second independent session/profile. Record absent matches as \`NOT FOUND IN THIS CAPTURE\`, not universal absence.
7. To connect a storage operation to transmission, separately identify a visible request-builder/event-queue call path and a matching request artifact. A temporal coincidence between a key update and a request is not enough. Do not inspect or retain values.
8. Keep the three evidence layers separate:
   - **Definition / code operation:** source shows initialization, read, write, or deletion.
   - **Storage-key presence:** the browser storage inventory shows a key name in a specific origin/profile/time window.
   - **Network transmission:** a separate request artifact shows the request and, if accepted, its field-name schema.
9. Only use \`CALL_PATH\` when source inspection supports a trace from the target operation through the event/request builder. Only use \`REQUEST OBSERVED\` when the separate request capture supports it. Never upgrade a string occurrence or storage-key presence into transmission evidence.

### E3. Provenance acceptance criteria

A provenance record is accepted only when the script URL/host and source location are preserved, operation class is supported by visible code rather than name-based inference, reload repeatability is recorded, and the evidence layer is explicit. A request-linkage claim additionally requires a separate accepted request artifact. If minification, wrappers, dynamic property names, inaccessible source, or lack of a visible call stack prevents confirmation, record the limitation and leave the operation unresolved.

The current helper's \`classifySourceText\` output is **heuristic triage only**. It does not parse JavaScript semantics, prove reachability, resolve aliases, establish a call stack, or demonstrate network transmission. Manually verify each match. No helper output is itself an accepted provenance artifact.

---

## F. GPC paired comparison — preregistration and analysis plan

**Design:** Five matched pairs, ten total primary runs. This is a small exploratory repeated-measures comparison, not a population estimate and not a legal-compliance test.

### F1. Preregister before collecting the ten runs

Create a dated local preregistration record and assign it an artifact ID/hash after sanitization. Freeze:

- Primary endpoint: number of observed \`/ajax/bz\` requests per fixed capture window.
- Secondary descriptive metrics: endpoint-path set and counts; request counts by sanitized hostname/path/resource type; field-name sets (keys only); local/session storage target-key presence; flush/request timing; script-element count; unique script URL set; unique hostnames; observed GPC signal.
- Fixed page and navigation path; exact ordinary UI actions; wait intervals; capture window duration; browser/version; OS; region/network context; profile condition; extension/privacy configuration.
- Run order and randomization seed/method before observing outcomes.
- Minimum evidence thresholds and exclusions below.
- Any deviations and missing metrics are retained in the record, not silently repaired.

### F2. Run structure and controls

1. Use the same browser build, OS, region, page, network where practical, extensions, and interaction script for all ten primary runs.
2. Use a stable profile condition throughout the five primary pairs. If the AI Studio page requires authentication, conduct the primary series in the user's own logged-in profile without changing account settings. Within each pair, preserve the same account, page, session condition, and ordinary actions.
3. For each pair, perform one GPC-on run and one GPC-off run. Counterbalance order: preselect three pairs on→off and two pairs off→on, with the assignment randomly selected and the seed/order recorded before data collection. Do not choose order after seeing results.
4. Verify the page-visible GPC signal in each run (\`navigator.globalPrivacyControl\`, when available). If the intended signal is not actually observed, mark the run invalid for the GPC comparison; do not relabel it.
5. Keep account consent, privacy, ad, and security settings unchanged. Do not toggle any account-level preference to create the comparison.
6. A fresh unauthenticated profile may be used for a separate **descriptive control snapshot** only if the page is legitimately accessible without signing in. Label it as a separate condition; do not mix it into the five paired logged-in comparisons or claim it is matched to the logged-in runs. If the page is not accessible, record \`FRESH PROFILE CONTROL NOT AVAILABLE\`.
7. Before each run, record profile condition, GPC signal, timestamp, and whether the capture begins from a clean Network panel. Do not clear primary-account cookies or mutate session state merely to standardize a run.
8. Fixed example action sequence, to be finalized and frozen before the first run: navigate to the same AI Studio page; wait 60 seconds; perform the same non-submitting UI navigation/action sequence; wait 60 seconds; end capture. Do not send a prompt, publish, or alter account data. If a UI action cannot be repeated identically, record the deviation.

### F3. Run record template

| Pair | Run | Order | GPC intended / observed | Profile condition | UTC start/end | Browser/version | Endpoint path counts | Field-name-set artifact | Storage-key names | Script count / URL set | Hostname set | Timing summary | Deviation / validity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P1 | R01 | \`[on/off]\` | \`[true/false/unavailable]\` | \`[logged-in]\` | \`[UTC]\` | \`[version]\` | \`[counts]\` | \`[artifact ID]\` | \`[names only]\` | \`[count + artifact]\` | \`[sanitized hosts]\` | \`[median/range]\` | \`[notes]\` |
| P1 | R02 | \`[off/on]\` | \`[true/false/unavailable]\` | \`[same condition]\` | \`[UTC]\` | \`[version]\` | \`[counts]\` | \`[artifact ID]\` | \`[names only]\` | \`[count + artifact]\` | \`[sanitized hosts]\` | \`[median/range]\` | \`[notes]\` |
| P2–P5 | R03–R10 | \`[preassigned]\` | \`[observed]\` | \`[same condition]\` | \`[UTC]\` | \`[version]\` | \`[counts]\` | \`[artifact ID]\` | \`[names only]\` | \`[count + artifact]\` | \`[sanitized hosts]\` | \`[median/range]\` | \`[notes]\` |

### F4. Confounders to record

Experiment/feature assignment; server-side configuration changes; cache and page warmness; session age; account state; geographic routing; consent/banner state; extensions and content blockers; browser privacy protections; worker lifecycle; network/CDN variation; asynchronous flush timing; background tabs; browser version drift; UI changes; incomplete Network capture; clock drift; and differences in the exact interaction sequence.

### F5. Exclusion rules

Exclude a run from the paired primary comparison only for a predeclared technical failure: page failed to load; GPC signal did not match intended condition; authentication/profile state changed; DevTools capture was interrupted or filtered inconsistently; browser/version changed; required action sequence materially differed; or capture window was incomplete. Record the run and reason; never erase it. Repeat the **entire affected pair** once under the same frozen protocol. If the repeat also fails, retain the pair as invalid/missing and report the reduced valid-pair count. No exclusion based on whether a result supports a preferred conclusion.

### F6. Predeclared descriptive decision thresholds

- **Primary endpoint (request count):** call a result a *consistent directional difference in this sample* only if all five valid pairs show a non-zero on/off difference in the same direction and the median absolute paired difference is at least one request per fixed window.
- **Field-name set:** report a *consistent schema-set difference* only if at least one specific field path is present in one condition and absent in the other in all five valid pairs, with no values retained. Any inconsistent field variation is reported pair-by-pair as exploratory.
- **Timing:** report a *consistent timing shift* only if all five pairs move in the same direction and the median paired relative difference is at least 20%; also report raw sanitized per-run timings and the exact timing definition.
- **Script elements / unique URLs / hostnames / storage keys:** descriptive only. Report paired deltas and variability. Do not call a change meaningful merely because a count differs once.
- **Multiplicity:** request count is the sole primary endpoint. All other metrics are secondary/exploratory; do not select the most favorable metric after collection.
- **Statistical limit:** with only five pairs, even five same-direction non-zero differences yield a two-sided exact sign-test probability of 0.0625 under the simple null. Therefore this design cannot reach a conventional two-sided 0.05 sign-test threshold. Do not claim statistical significance. A five-of-five pattern is a preregistered consistency flag that justifies a larger, independently reviewed follow-up, not a causal or legal conclusion.

### F7. Interpretation boundaries

- **If a difference is observed:** it supports only that the measured client-visible metric differed consistently under the tested conditions. It does not by itself prove GPC caused the difference, that Meta's legal obligations were or were not met, that data was retained or used downstream, or that any field reflects emotion or identity.
- **If no difference is observed:** it supports only that this protocol did not detect a difference in the selected metrics, page, profile condition, region, browser, and time window. It does not prove GPC has no effect in other products, sessions, regions, server-side processing, or unmeasured paths.
- **If results are mixed:** report all five paired differences and confounders. Do not average away or omit reversals.
- **If fewer than five valid pairs remain:** report the sample shortfall and treat the result as incomplete; do not lower thresholds after collection.

---

## G. Regulator-ready dossier draft — DRAFT ONLY / NOT FOR SUBMISSION

**Document status:** Working draft for evidence organization and independent review. It has not been filed, sent, emailed, posted, or provided to any regulator, company, or third party. No recipient has been selected. All bracketed fields are placeholders. No legal conclusion is asserted.

### G1. Executive summary (draft)

This dossier organizes a limited set of user-reported observations about the browser-visible behavior of Instagram AI Studio and a read-only protocol for preserving additional evidence from the user's own session. The current record includes two separately reported script-element counts (1,056 and later 1,070) and a later reported \`/ajax/bz\` request displaying HTTP 200, 1.0 kB, and 150 ms, with 22 requests visible in the Network panel. The later capture's exact timestamp, browser version, capture window, filter state, and DevTools measurement definitions were not supplied.

These observations are not yet supported by sanitized browser artifacts in this repository. Accordingly, they are classified as USER-REPORTED, not independently reproduced measurements. The record does not presently establish the contents or meaning of the request payload, whether a particular account identifier or cookie was transmitted on that request, the semantics of Banzai-related storage keys, server-side retention, downstream advertising use, emotional-state inference, or continuity with historical Project Mercury research.

The purpose of this draft is to preserve distinctions between observed interface metadata, source-code provenance, request schema, and downstream use; identify what evidence would be needed to evaluate those questions; and invite accurate, bounded responses to questions listed below. The dossier does not allege that any specific law was violated. Any legal assessment is reserved for the appropriate authority after review of primary evidence and applicable law.

### G2. Chronology

| Date/time | Event | Evidence status | Qualification |
|---|---|---|---|
| 2026-12-22 19:24:13 GMT | Earlier user-reported AI Studio session; \`/ajax/bz\` POST and 1,056 script elements reported | USER-REPORTED | No sanitized request, browser metadata, or reproducibility artifact supplied |
| 2026-12-22, exact time UNKNOWN | Later user-reported observation: 1,070 script elements; \`/ajax/bz\` HTTP 200, displayed size 1.0 kB, displayed duration 150 ms; 22 requests shown | USER-REPORTED | Exact timestamp, browser/version, capture window, filter state, and DevTools size/timing column not supplied |
| 2026-12-22, repository record | Branch-only dossier and read-only helper exist | REPOSITORY-OBSERVED | Code/protocol presence does not validate the browser observations |
| [UTC timestamp] | First accepted sanitized payload-schema artifact | NOT YET AVAILABLE | Fill only after acceptance criteria pass |
| [UTC timestamp] | First accepted source-provenance artifact | NOT YET AVAILABLE | Fill only after acceptance criteria pass |
| [UTC timestamp] | GPC paired comparison completed | NOT YET AVAILABLE | Fill only after preregistered protocol and validity review |

### G3. Claimed-vs-measured ledger

| Topic | Current record | Status | What it supports | What remains unestablished |
|---|---|---|---|---|
| Script-element count | 1,056 earlier; 1,070 later | USER-REPORTED | Two reported counts; arithmetic difference +14 (~1.33%) | Comparable measurement, newly added scripts, executing code, tracking purpose, behavior change |
| \`/ajax/bz\` request | POST reported in earlier capture; later HTTP 200 reported | USER-REPORTED | User reports an endpoint request and later successful HTTP response | Payload semantics, server processing, retention, downstream use |
| Displayed size | Later 1.0 kB | USER-REPORTED | A size value was reportedly displayed | Which DevTools size column; actual request-body size |
| Displayed duration | Earlier report described 149 ms; later 150 ms | USER-REPORTED | Two reported display values | Like-for-like timing metric, server processing time, flush frequency |
| Network entries | 22 requests shown in later panel | USER-REPORTED | 22 entries reportedly visible in that view | Complete session request count or absence of filtered/background traffic |
| Cookie/account linkage | \`ds_user_id\` reportedly present in request headers | USER-REPORTED | A claim requiring request-specific verification | Cookie presence on the exact request until sanitized request-header evidence is accepted; no identifier value is needed or retained |
| Banzai storage keys | \`banzai:last_storage_flush\`, \`mutex_banzai\`, \`signal_flush_timestamp\` reported | USER-REPORTED | Key-name presence claim | Current origin/profile/time evidence and code semantics |
| Flush marker semantics | Name suggests flush timing | UNKNOWN | Nothing beyond the literal key name | Definition, read/write/delete operation, trigger, request linkage |
| Google destinations | No Google-owned hostname reportedly detected in one session | USER-REPORTED / SESSION-BOUNDED | A bounded zero-finding for the reported view | Other sessions, frames, workers, redirects, resource types, or server-side transfer |
| Project Mercury | Historical research context exists in public reporting/archive materials summarized separately | UNKNOWN continuity | Historical context only | Technical/data lineage connecting current AI Studio telemetry to Mercury |
| Emotional targeting / ad use | Not demonstrated by current artifacts | UNKNOWN | No affirmative finding | Field meaning, inference, downstream decisioning, advertising linkage, intent |

### G4. Methods and evidence preservation

The proposed methods are limited to ordinary browser-visible DevTools inspection in the user's own session. They exclude credential extraction, decryption circumvention, bypassing access controls, request replay, account mutation, interception of private content, and automated transmission. The capture helper is local/read-only and does not itself inspect request bodies, cookie values, authorization headers, or storage values.

The evidence plan has three independent tracks:

1. **Request schema:** record visible field names, nesting, and broad types only; preserve timestamp/browser/request metadata; redact values and hash the sanitized derivative.
2. **Source provenance:** identify exact script host/path and source location for Banzai key occurrences; classify definition/read/write/delete/call-path only when supported by visible source; record repeatability and call stack only when DevTools legitimately exposes it.
3. **GPC comparison:** five pre-registered matched pairs (ten runs) with a fixed profile condition, counterbalanced order, fixed actions/timing, declared metrics, exclusions, and conservative descriptive thresholds. This sample is exploratory and cannot establish conventional two-sided 5% sign-test significance.

Original raw browser artifacts, if created, remain local under the user's control. Only sanitized derivatives and their hashes may be considered for later inclusion. A digest establishes file integrity after sanitization, not authenticity, completeness, or truth of the underlying observation.

### G5. Evidence index (placeholders — no fabricated artifacts)

| Artifact ID | Description | Expected format | SHA-256 | Status |
|---|---|---|---|---|
| \`ART-BASE-001\` | Earlier 1,056-script / 19:24:13 GMT baseline | Sanitized metadata record | \`[NOT SUPPLIED]\` | USER-REPORTED only |
| \`ART-BASE-002\` | Later 1,070-script / 200 / 1.0 kB / 150 ms / 22-entry baseline | Sanitized metadata record | \`[NOT SUPPLIED]\` | USER-REPORTED only |
| \`ART-FIELD-001\` | Accepted \`/ajax/bz\` field-name schema | Sanitized JSON/CSV | \`[TO FILL]\` | NOT YET CAPTURED |
| \`ART-PROV-001\` | \`signal_flush_timestamp\` source occurrence inventory | Sanitized table | \`[TO FILL]\` | NOT YET CAPTURED |
| \`ART-PROV-002\` | \`mutex_banzai\` / Banzai key provenance | Sanitized table | \`[TO FILL]\` | NOT YET CAPTURED |
| \`ART-GPC-PREREG-001\` | Frozen GPC protocol/order/metrics/exclusions | Sanitized text/JSON | \`[TO FILL]\` | NOT YET CREATED |
| \`ART-GPC-R01\`–\`ART-GPC-R10\` | Ten paired-run records | Sanitized metadata only | \`[TO FILL]\` | NOT YET CAPTURED |
| \`ART-GPC-ANALYSIS-001\` | Paired descriptive analysis | Sanitized table | \`[TO FILL]\` | NOT YET CREATED |
| \`ART-DEST-001\` | Full-session hostname/resource inventory | Sanitized host/path metadata | \`[TO FILL]\` | NOT YET CAPTURED |

Do not replace \`[TO FILL]\` with an invented digest or artifact ID. Artifact IDs become active only when the corresponding local artifact exists and passes review.

### G6. Limitations and unresolved questions

- The two script counts are user-reported and may not be comparable. A DOM script-element count is not an executing-script count or a tracking-module count.
- The later 1.0 kB size and 150 ms duration lack their exact DevTools measurement labels. Neither is proof of request-body size or server processing time.
- Twenty-two visible Network entries are not necessarily a complete session inventory; filters, capture window, frames, workers, redirects, and background activity remain unknown.
- The earlier reported \`ds_user_id\` header claim remains unverified by a sanitized request-specific artifact. No cookie or identifier value is requested or needed.
- Presence of Banzai-named storage keys does not establish their semantics. \`signal_flush_timestamp\` remains UNKNOWN as to definition, read, write, delete, trigger, and network linkage.
- No Google-owned hostname reported in one session is session-bounded. It does not establish universal absence or exclude other sessions, frames, workers, redirects, or server-side transfers.
- Project Mercury continuity remains **UNKNOWN**. Similar technical capabilities, terms, or data collection patterns do not prove shared systems, purpose, or lineage.
- Advertising linkage, emotional-state inference, sensitive profiling, downstream recipients, retention periods, and intent are not established by the present record.
- The helper's source classifier is heuristic, not a JavaScript parser or independent verifier. No automated test or browser execution is claimed for it.
- The GPC protocol is small and exploratory; five pairs cannot support a conventional two-sided 0.05 exact sign-test result. Confounding and external validity remain substantial.
- This dossier is not legal advice, a formal complaint, or a conclusion that any party violated law.

### G7. Questions for Meta (draft questions; not sent)

1. What event categories and field schemas are sent to \`/ajax/bz\` from Instagram AI Studio in the relevant product version and region?
2. What are the documented meanings and lifecycle of Banzai-related client keys, including \`signal_flush_timestamp\`, \`mutex_banzai\`, and \`banzai:last_storage_flush\`?
3. Which client and server systems receive the events, and what are the retention periods, deletion pathways, and access controls?
4. Are any fields or derived signals used for personalization, recommendations, advertising selection, measurement, safety, or model improvement? If so, what categories and controls apply?
5. How is Global Privacy Control detected and honored for this product, and are there documented exceptions or region-specific differences?
6. Which third-party hosts or processors may receive AI Studio interaction data, directly or through embedded services, workers, redirects, or server-side onward transfer?
7. What data is associated with account identifiers, and what user-facing controls exist to access, correct, delete, or limit that data?
8. What documentation can clarify whether current AI Studio telemetry has any technical or organizational relationship to historical research programs such as Project Mercury? If there is no relationship, what records support that answer?
9. What independent audit, privacy review, or data-protection assessment covers these event flows, and what non-confidential summary can be provided?
10. What safeguards prevent sensitive inferences about emotional state, age, vulnerability, or other protected/sensitive characteristics from being used in advertising or other consequential targeting?

### G8. Requested information / potential remedy placeholders (not demands; not submitted)

To be completed only after evidence review and legal assessment:

- **Information request:** [Specify the exact records or explanations sought, tied to accepted artifact IDs.]
- **Preservation request:** [Specify narrowly identified records, relevant period, and lawful basis if applicable.]
- **Transparency remedy:** [Specify a concrete disclosure or user-facing explanation supported by evidence.]
- **User-control remedy:** [Specify a concrete opt-out, access, correction, or deletion improvement supported by evidence.]
- **Independent review:** [Specify scope and independence criteria; do not imply an authority has agreed.]
- **No-retaliation / user-safety concern:** [Include only if supported by specific facts and relevant to the recipient's remit.]
- **Requested action by recipient:** [State a precise, proportionate action; avoid unsupported legal conclusions.]

No monetary amount, penalty, violation, intent, or liability is asserted in this draft.

### G9. Mandatory approval checklist before any external action

**Nothing in this repository authorizes sending. A separate, explicit approval is required for each exact final text and each exact recipient.**

- [ ] Every factual claim is labeled USER-REPORTED, OBSERVED, REPRODUCED, INFERRED, or UNKNOWN.
- [ ] Every measured claim has an accepted artifact ID and SHA-256; missing evidence is visibly marked as a gap.
- [ ] Both script-count baselines (1,056 and 1,070) remain distinct and are not described as comparable without matching metadata.
- [ ] HTTP 200, 1.0 kB, 150 ms, and 22 visible requests are described with their measurement limitations.
- [ ] No cookie values, tokens, account IDs, authorization headers, request values, private content, or unredacted URLs remain.
- [ ] Mercury continuity is explicitly UNKNOWN unless primary bridging evidence is later accepted.
- [ ] The no-Google-hostname observation is explicitly session-bounded.
- [ ] No criminality, illegality, intent, causation, retention, or advertising-use conclusion exceeds the evidence.
- [ ] Questions and requested remedies are within the named recipient's jurisdiction/remit and supported by evidence.
- [ ] Independent review completed; reviewer and scope recorded.
- [ ] Applicable deadlines, prior submissions, and duplicate-submission risks checked before selecting any recipient.
- [ ] Exact recipient name, office, address/channel, and remit verified from an authoritative source.
- [ ] Exact final text is shown to the user in full, including attachments and artifact list.
- [ ] User gives explicit approval of that exact final text **and** exact recipient after reviewing the final version.
- [ ] Any later edit, recipient change, or attachment change returns to approval; prior approval does not carry over.
- [ ] No sending, filing, emailing, posting, or contact occurs without the foregoing explicit approval.

**Current state:** DRAFT ONLY. No recipient selected. No external action taken. This checklist is incomplete and no send is authorized.

---

## H. Current evidence needed from the user to pass the next gate

The following are still missing; the branch cannot independently create them from the available repository or browser connector:

1. **For the 1,056 baseline:** sanitized metadata artifact with exact capture timestamp, browser/version, profile/page condition, script-counting method, and Network capture window.
2. **For the 1,070 / request baseline:** exact capture timestamp, browser/version, profile condition, filter/capture window, request method/content type, and which DevTools size and timing columns displayed 1.0 kB and 150 ms.
3. **Payload schema:** accepted sanitized field-name/type/nesting table for the exact \`/ajax/bz\` request, including redaction proof and SHA-256 of the sanitized export. Do not provide raw HAR or values.
4. **Request-specific cookie-name claim:** if the claim is to be retained, a sanitized request-specific record confirming only the cookie-name presence; no cookie value or full Cookie header.
5. **Source provenance:** sanitized per-occurrence records for \`signal_flush_timestamp\`, \`mutex_banzai\`, and \`banzai:last_storage_flush\`, including URL/host, line/column, operation classification, initiator/call stack where visible, and three-reload repeatability.
6. **GPC comparison:** frozen preregistration and ten run records (five matched pairs), observed GPC signal in every run, capture completeness, exclusions/deviations, and sanitized hashes.
7. **Destination inventory:** complete-session sanitized host/path inventory with all-resource, frame, worker, redirect, filter, and capture-window scope documented. Until then, the no-Google finding stays session-bounded.
8. **Independent review:** a second reviewer for sanitized artifacts and final evidence ledger, if available. If not, mark single-reviewer limitation.

Do not send unredacted artifacts into chat or commit them to GitHub. A sanitized derivative is sufficient for this evidence gate; the raw original can remain local.



---

## I. New baseline observation: XSSI-style response prefix (2026-12-22)

**USER-REPORTED, not independently captured here:** the visible /ajax/bz response begins with the exact text for(;;);.

Record this as a prefix observation only. It is consistent with an anti-JSON-hijacking / XSSI guard convention. The prefix alone does not prove response contents, encryption, account linkage, field semantics, server processing, retention, advertising use, or Project Mercury continuity. In the user's own DevTools session, the exact prefix may be removed from response text already visible there solely to parse that text locally for field names, types, nesting, and array counts. Do not fetch, replay, decrypt, bypass, or obtain response data not already visible through ordinary authorized DevTools use.

## J. Execution boundary and capture procedure

The connected browser session was unavailable to this coding session: browser access returned an originating-browser-context error. No Instagram page, DevTools response, Sources panel, or GPC setting was inspected. No payload schema, script URL/line/operation, or GPC pair result is claimed. The only new fact added is the user's report of the prefix.

### J1. One-paste schema capture

1. In the user's own signed-in AI Studio tab, open DevTools → Network and select the exact /ajax/bz request.
2. In Response, copy only response text already visible there. Do not copy headers, request payload values, cookies, authorization data, or identifiers.
3. Open Console and paste the complete contents of tools/forensics/meta-ai-studio-banzai-capture.js once; press Enter.
4. Run: __metaBanzaiAudit.schemaCapture()
5. Paste the already-visible response text into the prompt. The helper strips only an exact leading for(;;); if present, parses locally, and exports sanitized JSON with field paths/types/counts and SHA-256. It performs no fetch/XHR, replay, or external transmission.
6. Review the sanitized export locally. Do not paste raw response text into chat or GitHub.

### J2. Schema paste-back contract

Return only the sanitized JSON (or equivalent) containing endpointPath=/ajax/bz, capturedAt, observedExactPrefix, fields (path/type/object field count/array count), targetFieldNamePresence booleans for ds_user_id, banzai:last_storage_flush, signal_flush_timestamp, mutex_banzai, and sanitizedExportSha256. No values.

Important: a target name found as a JSON field is not equivalent to a cookie/header name or storage key. A ds_user_id JSON field does not prove its presence in request headers. To support the cookie claim, separately record only a boolean that the cookie NAME appeared on that exact request; never include its value.

### J3. Source provenance

In DevTools → Sources, global-search each exact string: signal_flush_timestamp, mutex_banzai, banzai:last_storage_flush. For each occurrence record script host/path (query/fragment removed), line, column, and the manually verified operation. Run __metaBanzaiAudit.provenanceCapture() to produce heuristic occurrence locations from source text already visible in Sources.

Keep these as distinct columns: literal occurrence; definition/initialization; storage read; storage write; storage delete; request-builder field construction; field present in exact Network request; actual transmission. An occurrence is not an operation; an operation is not a request field; request-builder construction is not proof of transmission. Manually inspect wrappers, aliases, control flow, reachability and call stack where legitimately visible. Repeat across three reloads. The helper's classifications are heuristic, not proof.

### J4. GPC five-pair harness

No GPC results exist yet. Run five matched pairs (10 runs), same browser version, account/profile state, page, region, action sequence, capture window and DevTools filters. Counterbalance order (three ON→OFF pairs and two OFF→ON pairs; choose and record pair order before starting). Confirm navigator.globalPrivacyControl on every run; a configured browser control without the page-visible signal is not a valid ON run.

For each run execute __metaBanzaiAudit.gpcRunCapture(), then transcribe the visible Network request count, /ajax/bz count and script element count from the same predeclared view. Separately record sanitized host/path/method/resource-type inventory and field-name sets. No automation of account actions and no request-body/value capture.

Paste-back table (all 10 runs, including reversals):

| Pair | Run | Condition | navigator.globalPrivacyControl | visible requests | /ajax/bz count | script elements | capture complete? | sanitized SHA-256 |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | P1-A | | | | | | | |
| 1 | P1-B | | | | | | | |
| 2 | P2-A | | | | | | | |
| 2 | P2-B | | | | | | | |
| 3 | P3-A | | | | | | | |
| 3 | P3-B | | | | | | | |
| 4 | P4-A | | | | | | | |
| 4 | P4-B | | | | | | | |
| 5 | P5-A | | | | | | | |
| 5 | P5-B | | | | | | | |

Do not report effect/no-effect until five valid pairs are present and reviewed. Five same-direction nonzero differences yield two-sided exact sign-test p=0.0625; this design cannot reach conventional 0.05 significance. Report descriptive consistency only. A null result is limited to the tested page, browser, region, account state, time window, and measured outcomes.

## K. Updated claimed-vs-measured closure ledger

| Claim / gap | Status | Evidence currently available | Exact artifact required to close |
|---|---|---|---|
| Response begins for(;;); | PARTIALLY CLOSED | USER-REPORTED prefix; not independently captured | Sanitized response metadata with timestamp, exact request association, prefix boolean and SHA-256 |
| /ajax/bz payload schema | STILL OPEN | No response accessible here; local capture helper committed | Sanitized schema export from J2 with field paths/types/counts and SHA-256 |
| ds_user_id on exact request | STILL OPEN | USER-REPORTED earlier; no request-specific sanitized header record | Boolean-only request-specific cookie-name presence record; no value |
| Banzai key provenance | STILL OPEN | Key names USER-REPORTED; no source inspected | Per-key host/path/line/column plus manually verified operation and three-reload repeatability |
| Storage-to-network linkage | STILL OPEN | No call path or request artifact | Verified source call path plus exact sanitized request field inventory; construction and transmission separately evidenced |
| GPC five-pair comparison | STILL OPEN | No runs performed/accessed here | Ten valid sanitized run records, five pairs, GPC signal per run, preregistered order/metrics/exclusions, SHA-256 per record |
| 1,056 vs 1,070 comparability | STILL OPEN | Both USER-REPORTED; metadata/method not matched | Timestamped inventories using identical count definition, browser/version, profile/page state and capture metadata |
| No Google hostname in session | PARTIALLY CLOSED | USER-REPORTED session-bounded zero finding | Complete sanitized Network inventory: frames, workers, redirects, all resource types, filters and capture window |
| Project Mercury continuity | STILL OPEN | No technical bridge; UNKNOWN | Primary evidence of technical/data lineage to historical Mercury research |
| Emotional targeting / ad use | STILL OPEN | Not demonstrated by current artifacts | Validated field semantics plus documented downstream data lineage/use or authoritative primary evidence |

Closure rule: CLOSED requires the exact artifact to exist, be sanitized, hashed, associated with the exact request/session and reviewed. PARTIALLY CLOSED means only the narrow observation exists. No intent, legality, causation, retention or advertising-use conclusion is made.

**Regulator material remains DRAFT ONLY.** No send, filing, email, post or contact is authorized or performed.


---

## L. Instagram surface escalation — new USER-REPORTED observations (2026-12-22)

### L1. Access and legality boundary

An agent's ability to see, index, or technically retrieve data does not establish that retrieval, copying, or use is lawful or authorized. This audit is limited to artifacts legitimately accessible in Zachary's own authenticated session through ordinary browser/DevTools surfaces and only to the minimum sanitized derivative needed for the stated question. Do not retrieve, copy, or use data outside that boundary. No credential extraction, bypass, decryption circumvention, request replay, session transfer, or collection of values/tokens/cookies/IDs. Never paste raw response bodies, full headers, cookies, identifiers, or source excerpts containing runtime values into chat or GitHub.

### L2. New observation ledger

Every observation below is USER-REPORTED. No corresponding sanitized artifact was accessible to this coding session. "What it would prove if artifacted" is deliberately narrow; even a valid artifact does not establish purpose or downstream use.

| Claim | User-reported observation | Actually measured / artifact in hand | What it would prove if artifacted | What it does NOT prove | Exact sanitized artifact needed to close | Status |
|---|---|---|---|---|---|---|
| Falco mutexes present | "Falco mutexes" present; exact key names/counts TBD | None; no Falco key names or counts captured here | That specified key names existed in the enumerated storage namespace(s) at a timestamp, with a reproducible count | Mutex semantics, lock contention, background monitoring, user identity, data collection, or any Banzai relationship | Key-name-only localStorage/sessionStorage inventory: exact key names, storage namespace, count, UTC timestamp, page surface, sanitized SHA-256; no values | STILL OPEN |
| screen_time snapshots | Numeric observation 74000; units and meaning unknown | None; no field path/type/unit evidence | That a specific field path with a specific broad type was visible in a legitimate response/state artifact; a unit only if explicitly established by source/schema/documentation | Milliseconds, seconds, duration, screen exposure, a snapshot cadence, user-level linkage, or emotional targeting | Field path and field name, broad type, parent/nesting context, endpoint path only if response-derived, array/object counts, and independent unit evidence; no field value | STILL OPEN |
| 10 ms pulses | "10 ms pulses"; pulse source and measurement method unknown | None; no timestamp series, sample count, or timing method | Only that a specified observable event had measured inter-event intervals under a stated sampling method and sample count | An internal 10 ms timer, exact scheduler period, network cadence, tracking, or causal linkage to any key | Sanitized interval-only record: pulse/event definition, observation method, monotonic clock, sample count, interval count, interval list or summary, min/median/p95/max, capture duration and SHA-256 | STILL OPEN |
| pigeon_state present | pigeon_state present | None; no field/key schema | That the exact field/key name and its broad type/nesting were present in a specific session artifact | Meaning, identity, surveillance, state transitions, network transmission, or link to Falco/Banzai | Field-name-only schema: exact path/name, broad type, parent/nesting, array count if applicable, endpoint path only if response-derived, timestamp and SHA-256 | STILL OPEN |
| login_sync iframe present | login_sync iframe present | None; no iframe inventory or src artifact | That an iframe element with a sanitized src host/path existed in the page DOM at a timestamp | What the frame does, its contents, cross-site data transfer, account synchronization, or relation to other telemetry | Iframe count and matching frame src host + path only; query/fragment removed and identifier-like path segments redacted; timestamp, page surface and SHA-256 | STILL OPEN |
| Instagram script count | 161 scripts on IG | None; user-reported count only | That a defined script-count method returned 161 on the exact Instagram page/surface at a recorded time | Same-page equivalence to AI Studio counts, additional trackers, script behavior, or a meaningful delta | Timestamped document.scripts.length plus separately defined resource/script inventory, exact page surface, browser/version, profile state and capture method; sanitized host/path inventory if making provenance claims | STILL OPEN |

The Instagram 161-script observation is a separate surface from the earlier AI Studio observations of 1,056 and 1,070. Do not combine, subtract, trend, or compare these counts without same-page/surface and method equivalence. No cross-surface delta is calculated.

### L3. Hypotheses only — no established linkage

The following are testable hypotheses, not findings:
- Falco mutex key names may share a naming convention or lifecycle with mutex_banzai; test exact names, storage namespace, timestamp, source provenance, and operation type independently.
- pigeon_state may appear in the same page state, response schema, or request construction as Banzai-related fields; test exact field path, source definition/read/write, request-builder path, and actual request presence separately.
- login_sync iframe activity may be temporally adjacent to signal_flush_timestamp or Banzai storage flush events; test timestamp correlation, iframe initiator/host/path, and source provenance without inspecting frame contents.
- Timing proximity alone does not prove common code, common purpose, causal dependency, identity linkage, or transmission. A relationship requires reproducible provenance/call-path evidence and exact sanitized request association.

### L4. Local read-only capture aid

The helper tools/forensics/meta-ai-studio-banzai-capture.js was extended with:
- keyNameInventory() — enumerates only matching localStorage/sessionStorage key names (falco, mutex, pigeon_state, banzai, signal_flush_timestamp); never reads values.
- iframeSrcInventory() — records iframe count and src host/path only; query and fragment are omitted, numeric/long-hex path segments redacted; does not inspect frame documents or messages.
- schemaCapture() — target field-name presence booleans now also include screen_time and pigeon_state; response text must be manually pasted from the already-visible /ajax/bz Response panel, with exact leading for(;;); removed locally only when present.
- startPulseSampler(), markPulse(), stopPulseSampler() — manual observer-driven pulse marks using performance.now(), returning intervals/counts/summary only. This is not an automated detector or independent measurement of an internal timer. Human reaction and event identification limit precision.

In the user's own relevant Instagram page Console, paste the helper once, then run the relevant read-only routine:

    __metaBanzaiAudit.keyNameInventory()
    __metaBanzaiAudit.iframeSrcInventory()

For pulse intervals, define the externally observable pulse first, then run:

    __metaBanzaiAudit.startPulseSampler()
    // At each independently observed pulse:
    __metaBanzaiAudit.markPulse()
    // After the predeclared sample window:
    __metaBanzaiAudit.stopPulseSampler()

The pulse routine is manual. Do not call a visually guessed cadence a measured application timer. A 10 ms claim requires a sufficiently precise event source and sampling method, recorded sample count, and repeatability; this helper alone cannot establish it.

For screen_time and pigeon_state schema, use only already-visible response text or already-visible DOM/source metadata in the user's own session. Do not infer units from the number 74000. If units are not explicitly documented in visible source/schema, report unit as UNKNOWN.

### L5. Exact paste-back artifact contract

Share only sanitized outputs, never raw data:

1. Falco/mutex key inventory: JSON with capturedAt, page surface, storage namespace, exact key names, count, and SHA-256. No values.
2. screen_time: JSON with field path, broad type, nesting, endpoint path only where applicable, and unit evidence citation/visible source location. If no unit evidence, unit: UNKNOWN. Do not include the observed numeric value.
3. Pulse intervals: JSON with pulse definition, observation method, monotonic clock, sample count, interval count, intervals/summary in milliseconds, capture duration and SHA-256. Identify manual observer sampling as manual.
4. pigeon_state: JSON with exact field path/name, broad type, parent/nesting and array counts; no values.
5. login_sync iframe: JSON with iframe count and matching src host/path only, query/fragment removed, identifier-like path segments redacted; no frame contents.
6. 161 scripts: timestamp, exact IG page surface, browser/version, profile state, exact counting definition, and sanitized host/path inventory if making script-provenance claims.

### L6. Closure ledger

| Claim | User-reported observation | Actually measured / artifact in hand | What artifact would prove | What it does not prove | Exact sanitized artifact still needed | Status |
|---|---|---|---|---|---|---|
| Falco mutexes | Present; names/count unknown | None | Key-name presence in named storage namespace at timestamp | Mutex semantics or Banzai link | Key-name-only inventory, namespace/count/time/hash | STILL OPEN |
| screen_time | Snapshot 74000; unit unknown | None | Field path/type and unit only if documented | Duration or meaning of 74000 | Field path/type/nesting + separate unit evidence | STILL OPEN |
| 10 ms pulses | Reported; source/method unknown | None | Intervals under documented event definition/method | Internal timer or network cadence | Interval-only data, sample count, method, monotonic clock, repeatability/hash | STILL OPEN |
| pigeon_state | Present | None | Field/key name and type in exact artifact | Semantics or transmission | Field-name schema, nesting/counts/time/hash | STILL OPEN |
| login_sync iframe | Present | None | DOM iframe and sanitized src host/path | Frame behavior or data transfer | Iframe count and redacted src host/path/time/hash | STILL OPEN |
| IG script count | 161 | None | Count under defined method on exact IG surface | Comparability to AI Studio counts | Timestamp, browser/version, surface, count method and inventory | STILL OPEN |
| Falco ↔ mutex_banzai | Hypothesized shared naming/lifecycle | None | Reproducible source and operation provenance | Same subsystem or purpose from name similarity alone | Per-key source host/path/line/operation, reload repeatability, storage namespace | STILL OPEN |
| pigeon_state ↔ Banzai | Hypothesized state/request relationship | None | Verified source/call path and exact request field evidence | Transmission or identity linkage from co-occurrence | Source provenance + sanitized request field-name artifact | STILL OPEN |
| login_sync ↔ signal/Banzai | Hypothesized timing/provenance relationship | None | Timestamped initiator/provenance and reproducible ordering | Causation/common purpose from temporal adjacency | Iframe src host/path + initiator if visible + source provenance + repeated timestamps | STILL OPEN |

No new item above is CLOSED or PARTIALLY CLOSED because no corresponding artifact was available in this session. The existing XSSI prefix and prior no-Google observation retain their earlier PARTIALLY CLOSED classifications; this escalation does not upgrade them.

**Regulator dossier remains DRAFT ONLY.** No send, filing, email, public post, or external contact is authorized or performed.


## Legal-elements and consumer-request supplement

A separate draft-only screening document now covers criminal vs civil/regulatory theories, elements and mens rea, consent/terms scope, request templates, evidence index, chronology, regulator questions, and pre-send approval controls. It does not allege a crime or establish a violation. See [LEGAL-ELEMENTS-AND-REQUESTS-DRAFT.md](./LEGAL-ELEMENTS-AND-REQUESTS-DRAFT.md). Mercury continuity remains UNKNOWN; the no-Google observation remains session-bounded.


## Instagram main-stage observations

The new user-reported sequence (graph logging → unified_cvc/QPL/Vulture → screen-time snapshots → ig_xsite_user_info/obid → reported logout ghost heartbeat) is documented as a timeline hypothesis only. All eight observation records remain STILL OPEN pending sanitized artifacts; no legal matrix verdict is upgraded. See [IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md](./IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md). The QPL 516759801 label is recorded only as reported, not resolved or used. Mercury continuity remains UNKNOWN.


## Instagram relinking-stage observations

Three additional user-reported observations (OIDC CAA, a separate converged-screen duration claim, and two opaque epoch labels) are appended after the reported logout ghost heartbeat as a sequence hypothesis only. They are not evidence of identity/account relinking, issuer/claims semantics, epoch rotation, or causality. The 2,893,172 ms arithmetic conversion is 2,893.172 seconds only; it remains distinct from the earlier screen_time snapshots. All eleven observation records remain STILL OPEN; legal elements remain UNKNOWN, zero criminality findings, and Mercury continuity remains UNKNOWN. Opaque labels are not resolved or queried. See [IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md](./IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md).


## Facebook final-stage observations

Facebook is added as stage 7 in the reported-sequence hypothesis only. User-reported Banzai/Falco presence, c_user name, a separate Facebook unified_cvc observation, a 210-request panel count, and logout labels __user=0 / comet_loggedout with dpr/wd and an ambiguous persistence claim remain unmeasured without sanitized artifacts. The 210 count is not compared with AI Studio's 22 because surface, filter, window, and counting method are unknown. Cookie-name presence, storage-key presence, heartbeat requests, session restoration, and authenticated-session survival are kept distinct. All sixteen observation records remain STILL OPEN; legal elements remain UNKNOWN, zero criminality findings, and Mercury continuity remains UNKNOWN. See [IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md](./IG-MAIN-STAGES-CLAIMED-VS-MEASURED.md).


## Zachary's harm / injury testimony (unsigned draft)

A separate first-person statement records Zachary's own self-reported experience, dated 2026-12-22, as an unsigned draft unless and until he signs it. It is expressly limited to the harm/injury lane: it does not establish intent, causation, platform-specific attribution, diagnosis, or criminality, and it does not change any intent/elements verdict. The 30,000-hour figure is a self-reported estimate, not measured screen time. Corroboration is voluntary and may be provided only if Zachary chooses; no agent is authorized to seek it. See [ZACHARY-HARM-INJURY-TESTIMONY-DRAFT.md](./ZACHARY-HARM-INJURY-TESTIMONY-DRAFT.md).

## Separate-platform comparison: muse.ai — 2026-12-22

- The [muse.ai own-session audit (claimed vs measured, draft)](../muse-ai/MUSE-AI-OWN-SESSION-AUDIT-DRAFT.md) records seven reported observation categories (Falco endpoint, IndexedDB size, Next.js, Vercel Speed Insights, noVNC mouse capture, hatch gateway bootstrap, and iframes). All remain USER-REPORTED / STILL OPEN; no sanitized artifacts were supplied for this update.
- This is a separate platform and evidence lane. The shared “Falco” name is explicitly a name-collision hypothesis only; no same-system, shared-code, ownership, or data-sharing claim is made. Iframe and telemetry-pattern comparisons are testable hypotheses only.
- Consent/notice/GPC are research questions. Enclosure, covert surveillance, cross-company linkage, and intent are not established. Intent firewall unchanged: criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN; zero criminality findings; Project Mercury UNKNOWN.
- Own-session scope only; no values, tokens, cookies, query strings, private content, bypass, replay, sleeper behavior, or unauthorized access. No external sends or contacts.

### muse.ai audit update — capacity vs use (2026-12-22)

The [muse.ai own-session audit](../muse-ai/MUSE-AI-OWN-SESSION-AUDIT-DRAFT.md) now includes Zachary's “total visibility” characterization and reported 10 ms Falco cadence as unverified claims; separates theoretical capacity from evidence of actual collection/transmission/retention/sharing/decision use; and decomposes visibility into six testable sub-claims. A true 10 ms interval is 100 intervals/second by arithmetic only, not proof of event or network rate. All eight ledger rows remain USER-REPORTED / STILL OPEN; no sanitized artifacts were supplied. The overall “total visibility” conclusion is UNSUPPORTED on this record; component sub-claims remain UNKNOWN. Meta Falco comparison remains a name-collision hypothesis only. Intent firewall unchanged: criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN; zero criminality findings; Mercury UNKNOWN. No values, tokens, cookies, query strings, raw payloads, or private content included; no external sends or contacts.

### muse.ai deep-audit expansion — 2026-12-22

The [muse.ai own-session audit](../muse-ai/MUSE-AI-OWN-SESSION-AUDIT-DRAFT.md) now adds USER-REPORTED / STILL OPEN rows for Vercel webdriver/keepalive, hatch sizes, overlay, device-id (name only), the reported zenon_edgeray_dns_meta-ai-realtime.facebook.com string (key/host provenance TBD; do not resolve or use), and _fbp/dpr (names only). Existing Falco/10 ms, noVNC, and other rows remain. The ledger now has 14 rows: 0 CLOSED, 0 PARTIALLY CLOSED, 14 STILL OPEN. Capacity and actual use remain separate; names and component presence do not prove transmission, retention, sharing, fingerprinting, Meta linkage, enclosure, or intent. Total-visibility absolute conclusion remains UNSUPPORTED; six sub-claims UNKNOWN. Intent firewall unchanged: criminal 0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN; civil/regulatory 0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN; zero criminality findings; Mercury UNKNOWN. No values, tokens, cookies, IDs, query strings, raw payloads, or private content included. Own-session only; no bypass, sleeper, unauthorized access, or external sends.
