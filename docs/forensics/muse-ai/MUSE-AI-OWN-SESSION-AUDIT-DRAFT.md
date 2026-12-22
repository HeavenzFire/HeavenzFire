# muse.ai own-session audit — claimed vs measured (draft)

**Date:** 2026-12-22  
**Scope:** Legitimate, ordinary DevTools-visible observations from the user's own session only.  
**Evidence baseline:** The observations below were supplied by the user for this audit. No sanitized browser artifacts were provided to this coding session. They are therefore USER-REPORTED, not independently measured or reproduced here.

## 1. Scope and handling boundary

This document records host/path, names, broad types, counts, and sizes only. Do not include or retain cookie values, tokens, credentials, request/response values, private content, URL query strings, URL fragments, or identifier-bearing path segments. Do not bypass controls, inspect unauthorized accounts or sessions, replay requests, defeat access controls, or use sleeper/stealth behavior. No collection outside the user's own legitimately accessible session.

A name, endpoint, storage size, framework marker, or DOM element is not proof of behavior, purpose, data transfer, retention, enclosure, or intent. “Artifacted evidence would prove” below means only the narrow fact directly represented by the specified sanitized artifact.

## 2. Claimed vs measured ledger

All fourteen rows remain **STILL OPEN**. No corresponding sanitized artifact was supplied here.

| Claim | User-reported | Artifact in hand | What artifacted evidence would prove | Innocent / lawful explanations | What it does NOT prove | Exact sanitized artifact needed | Status |
|---|---|---|---|---|---|---|---|
| /api/falco endpoint present | Endpoint path reported; host and request context not supplied | None | A timestamped, request-specific Network record could establish that this own-session page made a request to the recorded host and path, with method/status/resource type if visible | Application API route; feature or operational telemetry; diagnostics; performance or reliability reporting; ordinary application state exchange | That this is Meta's Falco; shared code, ownership, purpose, data sharing, identity linkage, tracking, enclosure, or intent | Sanitized Network metadata: host, path only, method, resource type, status, timestamp, initiator category if visible; query/fragment and identifier-like path segments removed; no headers, values, bodies, or cookies | STILL OPEN |
| IndexedDB reported at 15.3 MB | Browser UI reportedly displayed 15.3 MB; database/store names and record counts TBD | None | A local storage-usage snapshot could establish the displayed usage for the specified origin/profile/time and, separately, database/store names and record counts if enumerated safely | Local application state; offline cache; media or playback metadata; thumbnails; resumable work; performance cache; user-requested saved state | Tracking, telemetry contents, server transfer, retention duration, enclosure, sensitive-data collection, or intent; size alone says none of these | Timestamped origin-scoped storage estimate and database/store name-only inventory with record counts; document measurement method and browser/version; no record contents, keys containing identifiers, or values | STILL OPEN |
| Next.js present | Next.js reported in page/runtime | None | A sanitized source/DOM/runtime artifact could establish a Next.js framework marker or asset provenance in the examined page | Ordinary application framework, routing, rendering, hydration, code splitting, server/client rendering | Tracking, analytics, enclosure, cross-company linkage, data collection, or intent | Timestamped framework-marker evidence: host/path-only asset inventory or non-sensitive framework marker and method; query strings/fragments removed; no source dumps or runtime values | STILL OPEN |
| Vercel Speed Insights present | Speed Insights reportedly present | None | A sanitized DOM/script/resource inventory could establish that a named performance-insights integration was present in the examined page | Performance measurement, Core Web Vitals, reliability, user-experience diagnostics, operational optimization | Advertising use, profiling, covert surveillance, data contents, recipients, retention, enclosure, or intent | Timestamped script/DOM inventory with exact integration name, host/path, count, and resource type; query/fragment removed; no payload, identifiers, or values. To establish transmission, a separate sanitized request metadata record is required | STILL OPEN |
| noVNC mouse capture present | noVNC mouse-capture surface reported | None | A sanitized UI/source artifact and session-context record could establish that a noVNC remote-browser control surface was present and that the user's own interaction was routed through it, if documented | Remote-browser session that the user operates; ordinary remote desktop input handling; accessibility or interaction forwarding | Covert capture, recording outside the active remote session, collection by an unrelated party, surveillance, enclosure, or intent | Timestamped UI/context description; noVNC component/resource host/path and event-handler provenance at name/operation level; document who initiated/operated the remote session and visible notice/consent context. No coordinates, keystrokes, screen contents, or event payloads | STILL OPEN |
| hatch gateway bootstrap present | Bootstrap name reported; exact name, host/path, role, and provenance TBD | None | Sanitized asset/source metadata could establish that a bootstrap component with the specified name was loaded and, with verified source provenance, its narrow initialization role | Application gateway initialization; routing; session setup; service discovery; compatibility/bootstrap configuration | A hidden gateway, backdoor, persistence, enclosure, data exfiltration, cross-company linkage, or intent | Exact non-secret component name, host/path-only resource metadata, timestamp, resource type, and source provenance sufficient to identify the initialization call path; redact query/fragment and identifier-like path segments; no configuration values | STILL OPEN |
| “Total visibility” via 10 ms Falco | Zachary characterizes muse.ai as having “total visibility” via a 10 ms Falco cadence; the /api/falco cadence and payload scope are TBD | None; no timing samples, schema, payload metadata, initiator provenance, or transmission/retention evidence supplied | A properly documented timing series could establish an observed interval distribution for a specific event class and capture window. A sanitized schema could establish field names/types/counts. Neither alone establishes total visibility | User-directed remote-browser operation; application telemetry; performance diagnostics; local state; session-integrity checks; periodic batching or UI refresh | Complete input/screen visibility, all tabs/sites, identity linkage, retention, human/agent access, covert capture, enclosure, Meta linkage, or intent | Sanitized endpoint host/path and field-name/type/count schema; payload size/count metadata only; initiator provenance; timestamped samples with clock, method, sample count, window, jitter; separate timer/flush/frame/input/panel measurements; consent/notice/GPC context. No payload values, identifiers, tokens, cookies, or query strings | STILL OPEN |
| Vercel webdriver / keepalive | Presence reported; exact field/flag names and role TBD | None | If artifacted, a named field/flag and type could establish a client-side marker or keepalive mechanism in this own session; schema alone does not establish behavior | Framework/runtime compatibility; keepalive for connection continuity; diagnostics; performance or reliability | Bot-detection intent, fingerprinting use, automated classification, profiling, collection, or intent | Timestamped sanitized name-only DOM/source/resource metadata; exact field/flag names and broad types; counts; host/path; initiator provenance; any transmission requires separate request metadata. No values or query strings | STILL OPEN |
| hatch sizes | Size observations reported; figures, units, and measurement method not supplied | None | A repeatable measurement could establish the size of a specified bootstrap/resource/storage object at a specified time and scope | Bundle/resource size; cache/storage footprint; deployment artifact size; normal performance optimization | Data volume transmitted, user data volume, retention, tracking, enclosure, or intent | Exact size figures with units, object/resource name, scope, timestamp, browser/tool and measurement method; host/path only; count if relevant; no values or secrets | STILL OPEN |
| Overlay present | Overlay presence reported; role and owner TBD | None | A timestamped DOM/UI inventory could establish that an overlay element/component was present and its non-sensitive name/type | Player controls; accessibility layer; modal/dialog; loading/progress UI; remote-browser controls; app navigation | Monitoring, capture, hidden control, ownership by a third party, enclosure, or intent | Timestamped element/component name and broad type, count, parent/initiator category, sanitized host/path if resource-backed; visible user context; no DOM text, screen contents, or values | STILL OPEN |
| device-id name | Name reported only; value intentionally excluded | None | A schema or source-name artifact could establish that a field/key with this name exists and its broad declared type, if available | Device/session continuity; local cache namespace; service reliability; compatibility; anti-abuse/session integrity | Actual device identification, fingerprinting, identity linkage, cross-site tracking, collection, sharing, or intent | Name-only key/schema inventory; broad type if declared; count and source location/host/path; initiator provenance and consent/notice context. Never provide or inspect its value | STILL OPEN |
| zenon_edgeray_dns_meta-ai-realtime.facebook.com key/host name | Exact string reported as a key/host name; provenance/context TBD; do not resolve or use it | None | A sanitized source/key-name inventory could establish only that the string occurs in the user's own-session artifact and whether it is a key label or host label, if context safely distinguishes that | Arbitrary configuration/key label; cached metadata name; compatibility or diagnostic label; a literal string with no active network role | DNS lookup, network connection, Meta data flow, shared systems, identity linkage, ownership, or intent | Sanitized source context showing only key-vs-host classification, component name, broad type, count, file/resource host/path, and initiator provenance. Do not resolve, query, navigate to, or otherwise use this string; no values or query strings | STILL OPEN |
| _fbp / dpr names | Names reported only; values intentionally excluded; _fbp-to-Meta-Pixel relationship is a hypothesis requiring provenance | None | A sanitized name-only cookie/key/DOM inventory could establish presence of the literal names in a specific own-session interface and capture context | _fbp may be an inert/stale name or third-party integration artifact; dpr may be a device-pixel-ratio/display hint; ordinary compatibility/performance behavior | Cookie value, active cookie transmission, Meta Pixel loading, cross-site tracking, identity linkage, data sharing, consent state, or intent | Name-only inventory with storage class (cookie/local key/DOM/resource label), host/path and count; timestamp, initiator/resource provenance; separately artifact consent/notice/GPC state. Never capture values or cookie contents | STILL OPEN |
| Iframes present | Iframes reported; count and src inventory TBD | None | A timestamped DOM inventory could establish iframe count and each frame's sanitized src host/path in the examined page | Embedded player/content; authentication or support widget; application subview; analytics or performance component; sandboxed third-party content | What frame contents do, cross-site data transfer, account synchronization, identity linkage, enclosure, or intent | Iframe count plus per-frame src host/path only; strip query strings/fragments and redact identifier-like path segments; timestamp, page surface, browser/version, capture method, sanitized SHA-256. Do not inspect frame contents or messages | STILL OPEN |

### Status definitions

- **CLOSED:** The exact sanitized artifact exists, is associated with the specific own-session observation, is reproducible or independently reviewable, and proves the narrow claim stated.
- **PARTIALLY CLOSED:** A sanitized artifact proves only a narrower component of the claim; the remaining components are explicitly listed.
- **STILL OPEN:** No sufficient artifact is available, or the observation lacks the metadata needed to identify what was measured.

No row is CLOSED or PARTIALLY CLOSED in this update.

## 3. Consent, notice, and GPC — research questions only

These are open questions, not allegations or legal conclusions:

1. What notice was displayed to the user at the time of the capture, and what specific feature or measurement did it describe?
2. Was any relevant analytics/performance integration optional, essential, or configurable according to the contemporaneous product controls and documentation?
3. What consent or privacy preference state was visible in the user's own session, and what artifact establishes it?
4. Did the browser expose Global Privacy Control (navigator.globalPrivacyControl) in the captured session? The value and timestamp are not available in this audit.
5. If the user voluntarily performs a controlled own-session comparison, does the observable host/path/resource inventory differ with GPC on versus off under otherwise matched conditions? A difference would establish only an observed difference under those tested conditions, not legal compliance, server-side behavior, or intent.
6. What contemporaneous first-party documentation describes the integration's purpose, collected categories, recipients, retention, and controls?

Do not change account settings or consent choices as part of this audit. Do not infer that GPC applies to a particular processing activity or that a product complied or failed to comply based only on a client-side observation.

## 4. Comparison with Meta observations — hypotheses only

The following comparisons may guide future, legitimate own-session tests. They are not findings:

- **Name collision:** muse.ai's reported /api/falco and Meta-related “Falco” labels share a string only. The shared name is a name-collision hypothesis, not evidence of the same system, implementation, owner, code, purpose, or data sharing.
- **Telemetry patterns:** A future comparison of endpoint metadata, request timing, or performance/analytics resource categories could test whether observable patterns resemble one another. Similarity is not provenance or linkage.
- **Iframe / login_sync parallel:** muse.ai's reported iframes and the separately reported Meta login_sync iframe are only a structural analogy. Iframe presence alone says nothing about contents, authentication, identity linkage, synchronization, or common purpose.
- **IndexedDB / local state:** Local storage on both surfaces, if independently artifacted, would establish only local persistence mechanisms and measured metadata. It would not establish shared storage, common code, or transfer between companies.
- **Framework / gateway markers:** Next.js and a hatch bootstrap are not counterparts to Meta Banzai/Falco without source-level provenance. Do not infer equivalence from generic architecture labels.

Any future linkage claim requires independently artifacted provenance: exact host/path, source origin and version where available, a verified code or dependency relationship, and evidence of the specific data flow. Do not collect or compare values, identifiers, tokens, cookies, or private content.

## 5. Evidence protocol and closure gates

For each observation, preserve only a minimal sanitized derivative from the user's own ordinary browser interface:

- Record UTC timestamp, page surface, browser/version, measurement method, and capture completeness.
- Keep endpoint evidence to host/path, method, resource type, status, and counts where visible. Remove query strings and fragments.
- Keep IndexedDB evidence to aggregate usage, database/store names, and record counts. Never inspect or export record contents.
- Keep iframe evidence to count and sanitized src host/path. Do not inspect embedded documents, frame messages, or cross-origin contents.
- Keep source provenance to component names, host/path, line/operation labels, and a short analyst-authored explanation. Do not paste source excerpts containing runtime values or configuration secrets.
- Hash the sanitized artifact locally and record its SHA-256. A hash establishes integrity of that artifact, not truth of its interpretation.
- Preserve missing evidence as UNKNOWN; do not turn an unobserved item into a universal absence claim.

No helper, script, replay, bypass, stealth process, background capture, or unauthorized access is required or authorized by this audit.

## 6. Intent firewall and disposition (baseline; see updated counts in Section 9)

This muse.ai section does not change the existing intent firewall:

| Category | Supported | Unknown |
|---|---:|---:|
| Criminal intent | 0 | 5 |
| Civil/regulatory state-of-mind | 0 | 4 |

- **Criminality findings:** zero.
- **Project Mercury continuity:** UNKNOWN.
- **Enclosure:** not established.
- **Covert surveillance:** not established.
- **Cross-company linkage:** not established.
- **Intent:** not established.

All observations remain USER-REPORTED / STILL OPEN pending the exact sanitized artifacts listed above. This is a bounded technical audit of the user's own session, not a legal finding, diagnosis, or conclusion about any company's intent.

**Disposition:** Research and documentation only. Draft-only materials remain draft-only. No emails, requests, filings, public posts, or external contacts were sent or authorized by this document.


## 7. “Total visibility” and 10 ms Falco — capacity vs use

### 7.1 Claim boundary

“Total visibility” is Zachary's characterization of the reported muse.ai environment, not a measured fact or an established property of the platform. The reported /api/falco cadence, event classes, field schema, payload scope, recipients, retention, and access path are all UNKNOWN pending sanitized artifacts.

The 10 ms figure is USER-REPORTED. If a clocked and measured interval is exactly 10 milliseconds, the arithmetic rate is 1 / 0.010 seconds = **100 intervals per second**. This is interval arithmetic only. It is not a measured event rate, sample rate, request rate, payload rate, or evidence that any particular data was observed or transmitted.

### 7.2 Capacity-vs-use matrix

| Surface / mechanism | Capacity: what it could in principle support if specifically instrumented | Minimum field-name / type / count evidence needed to establish that capacity | Use: evidence needed to establish actual collection, transmission, retention, sharing, or decision use | Current evidence | Innocent / lawful explanations | What presence alone does NOT establish |
|---|---|---|---|---|---|---|
| Reported 10 ms /api/falco cadence | A periodic process could, in principle, schedule up to 100 intervals per second at a true 10 ms period. Event classes and scope depend on what is actually sampled and attached to those intervals | Timestamped interval samples; clock source and resolution; method; sample count/window; jitter; event field names/types/counts; distinction between timer ticks and emitted records | Sanitized request metadata (host/path, method, resource type, status, timestamp); field schema; payload byte/count metadata; initiator provenance; matched timing series; destination/recipient and retention evidence from authoritative documentation or user-accessible export/DSAR response | USER-REPORTED label and cadence characterization only; no artifacts | Diagnostics, heartbeat, batching schedule, session-integrity checks, performance sampling, periodic UI refresh | That every interval emits an event; that every event contains user input; that all activity is visible; that anything is transmitted or retained |
| noVNC mouse/input surface | If the active remote-browser operator uses it, an input channel may carry interaction events needed to control that remote session | Component/event-handler names; event class names; field names/types/counts at the interface boundary; provenance showing the events are part of the user's active remote session. Do not capture coordinates, keystrokes, or event values | Evidence that specific event categories were actually sent beyond the active remote-control channel, to which host/path, by what initiator, and for what documented purpose; access/retention records needed for broader use claims | USER-REPORTED noVNC mouse-capture surface; no event schema or transmission artifacts | Remote-browser control surface Zachary directs; ordinary remote desktop input forwarding; accessibility or interaction handling | Covert capture, capture outside the active remote session, recording by an unrelated party, or platform-wide input monitoring |
| Iframes | An embedded frame can render a distinct document or provide an embedded feature; it may have its own origin and network activity | Frame count; sanitized src host/path; frame name/type; parent/initiator relationship; field-name/type/count evidence only if a specific event interface is claimed | Request metadata and provenance for any claimed cross-frame transmission; documented message/event schema; evidence of recipient, retention, or decision use | Iframes reported; count and src inventory TBD | Embedded media/content, application subview, support/authentication widget, sandboxed third-party feature | Access to all tabs, all sites, parent-page private content, identity linkage, or cross-frame data transfer |
| IndexedDB, reported 15.3 MB | Local storage can hold application state, caches, media metadata, or other records; aggregate capacity is not a data-category inventory | Origin-scoped usage measurement method/time; database/store names; record counts; field names/types/counts from a schema-only view, without reading values or record contents | Evidence that identified categories were read by an application component, transmitted to a specific host/path, retained for a documented period, shared, or used in a decision. Separate evidence is needed for each stage | USER-REPORTED 15.3 MB only; database/store names and record counts TBD | Local state, offline cache, playback metadata, thumbnails, resumable work, performance cache, user-requested saved state | Tracking, transmission, retention period, remote access, data sharing, sensitive-data collection, or enclosure |
| Next.js | Framework can support routing, rendering, hydration, server/client application behavior | Non-sensitive framework marker or asset provenance; relevant component/route names; field schema only if a specific data path is asserted | A specific data-flow trace with initiator, destination host/path, field schema and request metadata; retention/sharing claims require separate evidence | USER-REPORTED framework presence only | Ordinary application framework, routing, rendering, code splitting, hydration | Tracking, telemetry semantics, hidden data access, enclosure, or intent |
| Vercel Speed Insights | A performance integration may collect performance-related measurements if enabled/configured | Exact integration marker; resource host/path; count/type; documented metric field names/types/counts from public or user-accessible schema, not payload values | Sanitized request metadata and field schema; first-party documentation or user-accessible records establishing recipients, retention, and any downstream use | USER-REPORTED presence only | Core Web Vitals, performance measurement, reliability diagnostics, user-experience optimization | Behavioral profiling, advertising use, content capture, identity linkage, or covert surveillance |
| hatch gateway bootstrap | A bootstrap may initialize routing, session setup, service discovery, or other gateway functions | Exact non-secret component name; loaded resource host/path; source provenance; initialization operation names; field names/types/counts for any claimed data interface | Evidence of a specific request or transfer initiated by the component, destination, field schema, recipient, retention, and actual downstream use | USER-REPORTED name only; exact role/provenance TBD | Gateway initialization, routing, service setup, compatibility/bootstrap configuration | Backdoor, persistence, exfiltration, enclosure, or intent |

**Capacity rule:** Component presence is not capacity proof. A capacity claim requires an artifact showing the relevant interface and its field names, types, and counts (or an equally narrow structural artifact). For example, noVNC presence alone does not establish that a telemetry component receives mouse events; an iframe alone does not establish that its parent can read frame contents; IndexedDB size alone does not reveal what records exist.

**Use rule:** Evidence must be staged. A local field/schema does not prove transmission. A request does not prove server retention. Retention does not prove sharing. Sharing does not prove a human or automated decision used the data. Each stage needs its own provenance and evidence.

### 7.3 “Total visibility” decomposed into testable sub-claims

Status refers to the evidence currently available for this audit, not to a universal claim that the capability is absent.

| Sub-claim | Status | What would be needed to support it | Innocent / lawful explanations to test first | What could exclude those explanations / narrow the claim |
|---|---|---|---|---|
| Input visibility (mouse, keyboard, other input) | UNKNOWN | Sanitized event-interface schema (field names/types/counts), component provenance, and evidence showing which event categories are actually delivered to which recipient and under what session state | Zachary-operated noVNC remote-browser control; ordinary input forwarding; accessibility interaction | Documented event routing outside the active remote-control channel, with recipient and purpose provenance. Do not collect actual keystrokes or coordinates |
| Screen/content visibility | UNKNOWN | A documented capture/stream interface and metadata proving whether frames or page content are accessed, by which component, at what scope, and where sent | Remote-browser display necessary for the session Zachary operates; ordinary rendering and preview | Provenance showing a separate capture path, its scope, destination, and access controls. Do not capture or export private screen content for this audit |
| Cross-tab / cross-site visibility | UNKNOWN | Explicitly documented browser permission/API scope or component interface; field schema and provenance; own-session evidence of the specific permitted scope | Same-origin app state; explicitly opened remote-browser tabs; normal embedded content; browser-enforced origin boundaries | Evidence of a specific cross-origin read or transmission that is not explained by granted permissions, user-directed session scope, or documented feature behavior |
| Identity linkage | UNKNOWN | Field-name/type evidence for identifiers, purpose and origin provenance, and independently verified joins across the relevant systems; actual values must not be copied into this audit | Session integrity, account continuity, anti-abuse, authentication, or service reliability | Authoritative schema/documentation or user-accessible export/DSAR response demonstrating a specific linkage purpose and flow. A shared label or opaque ID is insufficient |
| Retention | UNKNOWN | Documented retention schedule plus records/metadata establishing what category is retained, where, and for how long; a local IndexedDB size is not enough | Local cache, offline state, resumable playback/work, routine operational logs with limited retention | First-party retention documentation or user-accessible response that identifies the relevant category and duration; distinguish local cache from server retention |
| Human / agent access | UNKNOWN | Access-control documentation and auditable access records identifying role/category, purpose, and access event; no personal identities or private content needed here | Authorized support, reliability operations, moderation, or user-directed remote-session operation | Evidence of access outside the documented role/purpose or outside the active session, with provenance and reviewable access metadata |

**Overall “total visibility” claim:** UNSUPPORTED as an established conclusion on the present record. The six component sub-claims above remain UNKNOWN. “Unsupported” here means the absolute characterization is not established by the evidence supplied; it does not prove that every narrower capability is absent.

### 7.4 Timing: what “10 ms” must mean

A valid timing claim must identify which of these is being measured. They are not interchangeable:

1. **Timer interval:** scheduled callback or internal timer period.
2. **Network flush cadence:** intervals between outbound requests or batches.
3. **Frame sampling:** intervals between rendered/captured frames.
4. **Input sampling:** intervals at which an input interface samples or emits event metadata.
5. **Panel display granularity:** the rounding/resolution of a DevTools or dashboard display.

Required timing record:

- Clock source, clock resolution, and whether timestamps are monotonic or wall-clock.
- Measurement method and exact event being timestamped.
- Sample count and total observation window.
- Per-sample interval series or a privacy-safe summary sufficient to calculate median, range, and jitter; do not include payload values or identifiers.
- Whether samples are timer ticks, emitted records, network requests, frames, input events, or panel refreshes.
- Whether missed, coalesced, throttled, backgrounded, or batched intervals are observable.
- Browser/version, page surface, capture completeness, and UTC capture time.

A panel displaying “10 ms” may be rounded or may describe a timer rather than network transmission. A 10 ms timer does not prove a 10 ms network flush; a 10 ms flush does not prove 100 user events per second; and none of these proves that all user activity was observed.

No behavioral, psychological, neurological, addiction, or health effect is inferred from the reported timing.

### 7.5 Exact sanitized paste-back artifacts still needed

To move any row beyond STILL OPEN, provide only these sanitized derivatives from the user's own session:

1. **Endpoint metadata:** /api/falco host and path; method; resource type; status; timestamp; initiator category. Remove query strings, fragments, identifier-bearing path segments, headers, cookies, tokens, request/response values, and bodies.
2. **Schema-only artifact:** field names, broad data types, and counts for the relevant event/interface schema. No field values, identifiers, sample payloads, or private content.
3. **Size/count metadata:** request or batch byte sizes and record/event counts, if visible without opening payload contents; state measurement source and method.
4. **Initiator provenance:** non-sensitive script/component name and operation label sufficient to identify which component initiated the event or request; no secrets or runtime configuration.
5. **Timing summary:** clock/method, sample count, window, interval distribution and jitter, and explicit classification as timer, flush, frame, input, or panel timing.
6. **Consent/notice/GPC context:** timestamped notice/control labels and whether GPC was exposed in that own session; do not change settings for this audit and do not paste identifiers or values unrelated to the narrow preference state.
7. **Retention/sharing/access:** first-party policy or documentation excerpts, or user-accessible DSAR answers, limited to data category, purpose, recipient category, retention period, and access-role category. Redact personal data and identifiers.

A sanitized artifact hash may be included to support integrity, but a hash does not establish the truth of the artifact's interpretation. Do not supply HAR files, cookies, tokens, full URLs, raw payloads, private screen contents, IndexedDB records, or actual input events.

## 8. Relation to earlier 10 ms pulses and Meta Falco — hypotheses only

- **Earlier 10 ms pulses:** The reported muse.ai 10 ms characterization may be compared with Zachary's earlier 10 ms pulse observation only after both have independent timing records using known clocks, methods, sample counts, and windows. Similar interval values do not establish a common timer, implementation, event type, or purpose.
- **Falco name collision:** muse.ai's reported /api/falco and Meta-related “Falco” labels share a name only. This remains an explicit name-collision warning. Do not claim same system, shared code, ownership, data sharing, or cross-company linkage without independently verified source/dependency provenance and evidence of the specific data flow.
- **Telemetry-pattern comparison:** Similar request intervals, field names, or batching patterns could generate a research hypothesis. They are not attribution evidence by themselves.
- **No causal or behavioral inference:** Timing alone does not establish behavioral influence, neurological effect, addiction mechanism, or harm.

## 9. Updated claimed-vs-measured and intent counts

The observation ledger now contains **14 rows**: the prior eight categories plus six additional name/size/overlay observations (Vercel webdriver/keepalive; hatch sizes; overlay; device-id name; the reported zenon_edgeray_dns_meta-ai-realtime.facebook.com key/host string; and _fbp/dpr names). Falco, the 10 ms characterization, and noVNC remain represented in the existing rows. Current status:

| Status | Count |
|---|---:|
| CLOSED | 0 |
| PARTIALLY CLOSED | 0 |
| STILL OPEN | 14 |

The six “total visibility” sub-claims (input, screen/content, cross-tab/cross-site, identity linkage, retention, human/agent access) are all UNKNOWN. The overall absolute “total visibility” characterization is UNSUPPORTED as a conclusion on the present evidence.

Intent firewall is unchanged:

| Category | Supported | Unknown |
|---|---:|---:|
| Criminal intent | 0 | 5 |
| Civil/regulatory state-of-mind | 0 | 4 |

- **Criminality findings:** zero.
- **Project Mercury continuity:** UNKNOWN.
- **Enclosure:** not established.
- **Covert surveillance:** not established.
- **Cross-company linkage:** not established.
- **Intent:** not established.

All fourteen ledger observations remain USER-REPORTED / STILL OPEN. This bounded audit does not establish enclosure, intent, a Meta connection, or any behavioral/neurological effect.

**Disposition:** Research and documentation only. Draft-only materials remain draft-only. No emails, requests, filings, public posts, or external contacts were sent or authorized by this document.


## 10. Additional reported surfaces — capacity vs use

The following are additional USER-REPORTED observations. No sanitized artifacts were supplied for this update. The exact DNS-like string below is recorded only as a reported name; it must not be resolved, queried, navigated to, or used.

| Surface / name | Capacity if artifacted | Field/key names, types, counts, sizes needed | Use evidence needed | Innocent / lawful explanations | What presence does NOT prove |
|---|---|---|---|---|---|
| Vercel webdriver / keepalive | A webdriver-related marker or keepalive component could expose a runtime state or maintain connection continuity, depending on its actual interface | Exact non-sensitive field/flag names and broad types; count; host/path; component and initiator provenance | Request metadata and schema showing what is sent, to whom, and when; retention/sharing/decision evidence separately | Framework/runtime compatibility; keepalive for connection continuity; diagnostics; performance/reliability | Bot-detection intent, fingerprinting use, automated classification, profiling, collection, or intent |
| hatch sizes | A measured size may characterize a named resource, bootstrap bundle, or local storage object | Size figures with units, named object/resource, scope, timestamp, measurement tool/method, host/path, count | To establish transmission, actual request metadata and byte counts; retention requires separate records or policy; sharing/decision use requires further provenance | Bundle/resource size; cache/storage footprint; deployment artifact size; performance optimization | Data volume transmitted, user data volume, retention, tracking, enclosure, or intent |
| Overlay | An overlay component can display or mediate an interface layer | Component/element name, broad type, count, parent/initiator category, resource host/path if applicable | Evidence of a specific data interface or outbound flow, initiator, recipient, and documented purpose | Player controls; accessibility layer; modal/dialog; loading/progress UI; remote-browser controls; navigation | Monitoring, capture, hidden control, third-party ownership, enclosure, or intent |
| device-id (name only) | A field/key name could indicate a schema slot or namespace; it does not reveal whether populated or used | Name only, broad declared type if available, count, source location/host/path, initiator provenance | Specific request metadata and schema proving whether a device-related category is actually transmitted; retention/sharing/access evidence separately | Device/session continuity; local cache namespace; reliability; compatibility; anti-abuse/session integrity | Actual device identification, fingerprinting, identity linkage, cross-site tracking, collection, sharing, or intent |
| zenon_edgeray_dns_meta-ai-realtime.facebook.com (reported key/host string only) | A literal string may label a key or host-like resource; no network capacity can be inferred from the string alone | Key-vs-host classification, component name, broad type, count, source/resource host/path, initiator provenance | Only an independently observed own-session request to a separately verified host/path could establish a connection; actual flow, recipient, retention, and sharing need separate evidence. Do not resolve or use the reported string | Arbitrary configuration/key label; cached metadata name; compatibility/diagnostic label; inactive literal string | DNS lookup, connection, Meta data flow, shared systems, identity linkage, ownership, or intent |
| _fbp / dpr (names only) | A name-only artifact may identify a cookie/key/DOM/resource label; _fbp's association with Meta Pixel remains a hypothesis until resource provenance and consent context are established | Name only; storage class; host/path; count; timestamp; initiator/resource provenance; consent/notice/GPC labels | Separate request metadata and source provenance for any claimed transmission; first-party or user-accessible documentation for purpose, recipients, retention, and controls | _fbp may be stale/inert or reflect an integration artifact; dpr may be a display/device-pixel-ratio hint; ordinary compatibility/performance behavior | Cookie value, active transmission, Meta Pixel loading, cross-site tracking, identity linkage, data sharing, consent state, or intent |

### No-value handling

- The reported device-id, _fbp, and dpr items are **names only**. Do not inspect, export, copy, hash, or submit their values.
- Do not resolve, query, navigate to, or otherwise use the reported zenon_edgeray_dns_meta-ai-realtime.facebook.com string. A hostname-like substring inside a key name is not evidence of DNS activity or a request.
- For Vercel webdriver/keepalive, do not infer bot detection or fingerprinting from a marker name. Establish actual use only through separate, sanitized schema and request provenance.
- For hatch sizes, do not add a size claim until the units, measurement method, object scope, and timestamp are artifacted.
- For overlays, do not infer capture or control from visual presence alone.
- noVNC remains covered by the existing ledger and capacity/use matrix: a user-directed remote-browser control surface is an ordinary explanation. Covert capture is not established.

The overall “total visibility” conclusion remains **UNSUPPORTED**; the six component sub-claims remain **UNKNOWN** absent new artifacts. The intent firewall remains unchanged.
