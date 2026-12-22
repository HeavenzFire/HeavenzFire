# muse.ai own-session audit — claimed vs measured (draft)

**Date:** 2026-12-22  
**Scope:** Legitimate, ordinary DevTools-visible observations from the user's own session only.  
**Evidence baseline:** The observations below were supplied by the user for this audit. No sanitized browser artifacts were provided to this coding session. They are therefore USER-REPORTED, not independently measured or reproduced here.

## 1. Scope and handling boundary

This document records host/path, names, broad types, counts, and sizes only. Do not include or retain cookie values, tokens, credentials, request/response values, private content, URL query strings, URL fragments, or identifier-bearing path segments. Do not bypass controls, inspect unauthorized accounts or sessions, replay requests, defeat access controls, or use sleeper/stealth behavior. No collection outside the user's own legitimately accessible session.

A name, endpoint, storage size, framework marker, or DOM element is not proof of behavior, purpose, data transfer, retention, enclosure, or intent. “Artifacted evidence would prove” below means only the narrow fact directly represented by the specified sanitized artifact.

## 2. Claimed vs measured ledger

All seven rows remain **STILL OPEN**. No corresponding sanitized artifact was supplied here.

| Claim | User-reported | Artifact in hand | What artifacted evidence would prove | Innocent / lawful explanations | What it does NOT prove | Exact sanitized artifact needed | Status |
|---|---|---|---|---|---|---|---|
| /api/falco endpoint present | Endpoint path reported; host and request context not supplied | None | A timestamped, request-specific Network record could establish that this own-session page made a request to the recorded host and path, with method/status/resource type if visible | Application API route; feature or operational telemetry; diagnostics; performance or reliability reporting; ordinary application state exchange | That this is Meta's Falco; shared code, ownership, purpose, data sharing, identity linkage, tracking, enclosure, or intent | Sanitized Network metadata: host, path only, method, resource type, status, timestamp, initiator category if visible; query/fragment and identifier-like path segments removed; no headers, values, bodies, or cookies | STILL OPEN |
| IndexedDB reported at 15.3 MB | Browser UI reportedly displayed 15.3 MB; database/store names and record counts TBD | None | A local storage-usage snapshot could establish the displayed usage for the specified origin/profile/time and, separately, database/store names and record counts if enumerated safely | Local application state; offline cache; media or playback metadata; thumbnails; resumable work; performance cache; user-requested saved state | Tracking, telemetry contents, server transfer, retention duration, enclosure, sensitive-data collection, or intent; size alone says none of these | Timestamped origin-scoped storage estimate and database/store name-only inventory with record counts; document measurement method and browser/version; no record contents, keys containing identifiers, or values | STILL OPEN |
| Next.js present | Next.js reported in page/runtime | None | A sanitized source/DOM/runtime artifact could establish a Next.js framework marker or asset provenance in the examined page | Ordinary application framework, routing, rendering, hydration, code splitting, server/client rendering | Tracking, analytics, enclosure, cross-company linkage, data collection, or intent | Timestamped framework-marker evidence: host/path-only asset inventory or non-sensitive framework marker and method; query strings/fragments removed; no source dumps or runtime values | STILL OPEN |
| Vercel Speed Insights present | Speed Insights reportedly present | None | A sanitized DOM/script/resource inventory could establish that a named performance-insights integration was present in the examined page | Performance measurement, Core Web Vitals, reliability, user-experience diagnostics, operational optimization | Advertising use, profiling, covert surveillance, data contents, recipients, retention, enclosure, or intent | Timestamped script/DOM inventory with exact integration name, host/path, count, and resource type; query/fragment removed; no payload, identifiers, or values. To establish transmission, a separate sanitized request metadata record is required | STILL OPEN |
| noVNC mouse capture present | noVNC mouse-capture surface reported | None | A sanitized UI/source artifact and session-context record could establish that a noVNC remote-browser control surface was present and that the user's own interaction was routed through it, if documented | Remote-browser session that the user operates; ordinary remote desktop input handling; accessibility or interaction forwarding | Covert capture, recording outside the active remote session, collection by an unrelated party, surveillance, enclosure, or intent | Timestamped UI/context description; noVNC component/resource host/path and event-handler provenance at name/operation level; document who initiated/operated the remote session and visible notice/consent context. No coordinates, keystrokes, screen contents, or event payloads | STILL OPEN |
| hatch gateway bootstrap present | Bootstrap name reported; exact name, host/path, role, and provenance TBD | None | Sanitized asset/source metadata could establish that a bootstrap component with the specified name was loaded and, with verified source provenance, its narrow initialization role | Application gateway initialization; routing; session setup; service discovery; compatibility/bootstrap configuration | A hidden gateway, backdoor, persistence, enclosure, data exfiltration, cross-company linkage, or intent | Exact non-secret component name, host/path-only resource metadata, timestamp, resource type, and source provenance sufficient to identify the initialization call path; redact query/fragment and identifier-like path segments; no configuration values | STILL OPEN |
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

## 6. Intent firewall and disposition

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
