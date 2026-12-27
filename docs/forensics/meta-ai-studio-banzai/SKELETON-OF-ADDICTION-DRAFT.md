# “Skeleton of Addiction” — Zachary's Account Framework (Draft)

**Attribution:** Zachary's named framework / summary of his own account.  
**Date:** 2026-12-22. **Status:** Draft; definition and framing to be confirmed by Zachary.  
**Evidence classification:** Claimed vs measured; user-reported observations remain unverified unless an artifact is expressly identified.  
**Scope:** Own-session, ordinary DevTools-visible audit only. Record names, types, counts, and timings; no token/cookie/field values, credentials, private content, or URL query strings/fragments. No bypass, sleeper activation, unauthorized access, credential extraction, decryption circumvention, or replay.

## Definition and source check

A repository-wide phrase search for “Skeleton of Addiction” found no prior definition in the accessible repository search results. This document therefore does **not** attribute an established definition to an earlier dossier source. The phrase is used here only as the organizing skeleton below, provisionally attributed to Zachary; **Zachary must confirm or revise this definition**.

This is not an established diagnosis, addiction model, validated mechanism, scientific finding, legal conclusion, or finding about any company or platform. “Addiction” in the title is Zachary's chosen framing, not a clinical diagnosis.

## The seven bones

### 1. Exposure bone

- **Zachary's account:** He says he was a kid when the platforms came out and estimates 30,000 hours by age 30.
- **Claimed vs measured:** Both are self-reported. The 30,000-hour figure is an unverified estimate, not measured screen time. No calculation method, platform-by-platform scope, date range, or corroborating records are presently in hand. Childhood timing also needs dates/platform context before comparison with product launch histories.
- **What would substantiate the narrow claim:** Zachary's voluntary explanation of the estimate and date range, plus records he chooses to provide (for example, his own account exports or device-level usage summaries) with provenance and scope. These could support duration estimates, not necessarily subjective exposure or causation.
- **Innocent / alternative explanations:** Recall error, overlapping device sessions, background activity, shared devices/accounts, time-zone/date boundaries, incomplete exports, or counting active and idle time differently.
- **Status:** USER-REPORTED / STILL OPEN.

### 2. Loop bone

- **Zachary's account:** “Gambling algorithms / engagement loops affected me.” He also says, “My mind will never recover.”
- **Claimed vs measured:** These are Zachary's own words in the unsigned harm/injury testimony dated 2026-12-22. They preserve his reported experience; they are not independently measured effects. “My mind will never recover” is not a prognosis, diagnosis, or expert opinion.
- **What would substantiate the narrow claim:** Zachary's optional first-person expansion describing the experiences, approximate dates, services he personally identifies, what he observed, and how he attributes the experience. Voluntary contemporaneous records may corroborate chronology. Any clinical question is separate and belongs to an evaluator Zachary chooses.
- **Innocent / alternative explanations:** Ordinary recommendation/ranking, personalization, notifications, product engagement, A/B testing, autoplay, or other design behavior may be experienced as a loop without proving gambling mechanics, intent, or a causal effect. Similar surface patterns can arise from distinct systems.
- **Status:** TESTIMONY RECORDED / UNSIGNED DRAFT; subjective experience remains self-reported.

### 3. Telemetry bone

The following are **user-reported labels, stages, or observations**, not findings of purpose, collection semantics, identity linkage, or harm. Unless a specific sanitized artifact is later catalogued, each remains **STILL OPEN**. Names only; no values are included or requested.

| Reported item (name only) | Claim status | What a sanitized artifact could establish | What it cannot establish by itself |
|---|---|---|---|
| Banzai / Falco | USER-REPORTED / STILL OPEN | Label or component-name presence, surface, timestamp, visible source | Event meaning, purpose, targeting, or harm |
| mutexes / mutex_banzai | USER-REPORTED / STILL OPEN | Exact label, namespace, broad type, timestamp, visible provenance | Shared implementation, lock state, or behavioral purpose |
| signal_flush_timestamp | USER-REPORTED / STILL OPEN | Name presence and broad type in a visible storage inventory | Actual flush semantics, frequency, or retained data |
| pigeon_state | USER-REPORTED / STILL OPEN | Name presence, surface, timestamp, visible source | Identity linkage or state meaning |
| login_sync | USER-REPORTED / STILL OPEN | Visible label/iframe or resource presence and provenance | Successful login, cross-service identity linkage, or persistence |
| graph logging | USER-REPORTED / STILL OPEN | Exact visible label/event name and capture context | Graph meaning, relationship map, or profiling |
| unified_cvc | USER-REPORTED / STILL OPEN | Name presence and visible context | Meaning, account linkage, or purpose |
| screen-time values | USER-REPORTED / STILL OPEN | Sanitized metric label, unit, and measurement context if documented | Active use, total exposure, psychological effect, or comparability across captures |
| ig_xsite_user_info / obid | USER-REPORTED / STILL OPEN | Name presence, broad type, and visible request/source context | Identity resolution, cross-site linkage, or actual value semantics |
| QPL label | USER-REPORTED / STILL OPEN | Literal label and visible context | Meaning or function of the opaque identifier |
| Vulture | USER-REPORTED / STILL OPEN | Literal label and visible source context | Tracking, profiling, or behavioral purpose |
| logout ghost / dpr / wd | USER-REPORTED / STILL OPEN | Name-only post-logout observation, timestamp, and request/UI context | Authenticated session survival or restored identity |
| OIDC CAA / epoch labels | USER-REPORTED / STILL OPEN | Literal label presence and visible flow stage | Issuer, claims, account linkage, or epoch meaning |
| Facebook c_user / comet_loggedout | USER-REPORTED / STILL OPEN | Cookie/key **names only** or visible UI labels, and logout-stage context | Cookie contents, authenticated state, logout failure, or cross-product linkage |
| LSD label | USER-REPORTED / STILL OPEN | Literal label presence and visible provenance | Expansion, drug-related meaning, feature, or purpose |
| jazoest name | USER-REPORTED / STILL OPEN | Field/key name and broad type only | Field value, function, validation, or intent |
| 10 ms pulses | USER-REPORTED / STILL OPEN | Value-free timing summary with clock, method, sample count, and phase | Mechanism, continuous operation, or neurological/behavioral effect |

- **Harm-lane relevance if credited:** These may supply technical context for the environment Zachary says he experienced. No individual telemetry name has been tied by an artifact to his subjective experience or injury. That link must not be invented.
- **Innocent / alternative explanations:** Session integrity; CSRF and anti-abuse protections; concurrency control; event batching; diagnostics; performance instrumentation; polling/heartbeat; rendering/timer cadence; reliability; and ordinary authentication or synchronization. These are candidate explanations, not findings.
- **Artifact gate:** For each row, a sanitized capture should show only literal name, broad type if visible, surface, timestamp, method/measurement context, and source/initiator host/path without query strings. No values, cookies, tokens, payloads, or raw HAR upload.
- **Status summary:** All listed items remain USER-REPORTED / STILL OPEN pending claim-specific sanitized artifacts. A presence artifact closes only presence in that particular capture, not meaning or purpose.
- **Telemetry inventory count:** 17 distinct reported label/group rows; **0 CLOSED / 0 PARTIALLY CLOSED / 17 STILL OPEN**. Grouped rows (for example, Banzai/Falco and Facebook c_user/comet_loggedout) are not separate counts for each name.

### 4. Persistence bone

- **Zachary's reported sequence:** Logout ghost / “Session persists” / relinking observations were described in prior notes. The sequence and any relationship among them remain user-reported hypotheses, not proven relinking.
- **Claimed vs measured:** No artifact in this summary establishes that an authenticated session survived logout, that an account was relinked, or that identity state persisted. Cookie/key-name presence, storage-key presence, heartbeat requests, and session restoration are distinct propositions.
- **What would substantiate the narrow claim:** Paired, timestamped, ordinary own-session captures before and after a normal logout, with name-only metadata and a clear test protocol; separately document visible signed-out UI state, request names/timing, and any normal user-initiated sign-in transition. Do not inspect or record cookie/token values or replay requests.
- **Innocent / alternative explanations:** Anonymous heartbeat, cache or static-resource requests, analytics queue flush, service-worker activity, CSRF/session cleanup, browser prefetch, delayed UI updates, or stale display state. A request after logout does not alone establish an authenticated session.
- **Status:** USER-REPORTED / STILL OPEN; relinking unproven.

### 5. Consent / notice bone

- **Zachary's question:** What did the service disclose, and what was actually observed in the session?
- **Claimed vs measured:** Disclosure-to-behavior comparison is UNKNOWN until the applicable terms, privacy notices, consent screens, settings, dates/versions, and corresponding sanitized captures are preserved. The current dossier does not establish that notice and observed behavior diverged.
- **GPC:** Paired Global Privacy Control (GPC) runs have **not yet been performed** in this evidence record. No result is claimed.
- **What would substantiate the narrow claim:** Preserve dated/versioned notice and settings documents applicable to the relevant account/region/time; record consent state and visible control settings; conduct repeatable ordinary own-session paired runs with GPC disabled/enabled where supported, controlling for account, browser, profile, and capture window. Record request/label names and counts/timing only. Document limitations and repeatability.
- **Innocent / alternative explanations:** Notice version mismatch, region/account differences, consent state, browser extensions, cache, personalization settings, security/anti-abuse processing, required service operations, or incomplete capture/filter scope.
- **Status:** UNKNOWN / STILL OPEN.

### 6. Harm bone

- **Zachary's account:** Harm testimony is kept in the separate first-person document, “Zachary's Testimony — Harm / Injury Lane,” dated 2026-12-22, explicitly unsigned draft. It records his words and self-reported estimate, not a finding about a company.
- **Claimed vs measured:** Testimony is evidence that Zachary made the statement; the experiences, duration estimate, injury, damages, and causal attribution are not independently established by the statement alone.
- **What would substantiate the narrow claim:** Only corroboration Zachary voluntarily chooses and directs, such as his own account exports, records he elects to share, or evaluation by a qualified professional he chooses. No agent or worker is authorized to seek records or contact anyone on his behalf without separate direction.
- **Innocent / alternative explanations:** Multiple possible contributors to subjective experience and duration estimates; chronology, platform attribution, exposure measurement, and causation require separate proof. Do not medicalize or diagnose.
- **Status:** TESTIMONY RECORDED / UNSIGNED; corroboration optional and consent-gated.

### 7. Intent bone

- **Current state:** **EMPTY / UNPROVEN.** The skeleton does not establish mens rea or a criminal or civil/regulatory state-of-mind element.
- **Current matrix counts:** Criminal intent candidate rows: **0 SUPPORTED / 0 UNSUPPORTED / 5 UNKNOWN**. Civil/regulatory state-of-mind candidate rows: **0 SUPPORTED / 0 UNSUPPORTED / 4 UNKNOWN**. **Zero criminality findings. Project Mercury continuity: UNKNOWN.**
- **What could legitimately add evidence (“put flesh on this bone”):**
  1. Authenticated, date- and actor-attributed comparison showing a material divergence between what a specific notice/consent control represented and what the system actually did in the same scope.
  2. Reproducible paired opt-out / GPC / revocation tests showing what changed or persisted, with receipt, timing, scope, controls, and benign explanations tested. These paired GPC runs have not yet been done.
  3. Authenticated admissions, design documents, decision records, or internal communications obtained through lawful process and tied to responsible actors, relevant dates, knowledge, and the precise legal element.
  4. Independent corroboration of attribution, system behavior, and the applicable legal standard. A telemetry label or user experience alone is not enough.
- **Innocent / alternative explanations:** Security/session integrity, CSRF and anti-abuse controls, concurrency management, diagnostics, performance, polling/heartbeat, delayed cleanup, caching, notice/version mismatch, incomplete observation, and ordinary product operation. Test these before drawing intent inferences.
- **Status:** UNKNOWN; no intent verdict changes authorized by this summary.

## One-page claimed-vs-measured view

| Bone | What is claimed | What is measured / artifacted here | Current evidence status |
|---|---|---|---|
| Exposure | Childhood platform exposure; 30,000 hours by age 30 | No time-use export or calculation method in hand | USER-REPORTED; STILL OPEN |
| Loop | Gambling algorithms / engagement loops affected Zachary; lasting impact in his words | First-person unsigned testimony exists; no independent causal or clinical measure | TESTIMONY RECORDED; not diagnosis or causation |
| Telemetry | Named client labels/stages and 10 ms pulses | No new sanitized artifacts supplied for this summary; prior observations remain user-reported unless individually artifacted | USER-REPORTED; STILL OPEN |
| Persistence | Logout ghost, “Session persists,” relinking sequence | No proof of authenticated session survival or relinking | HYPOTHESIS; STILL OPEN |
| Consent / notice | Possible difference between disclosure and observed behavior | Applicable notices/settings and paired tests not assembled; GPC paired runs not performed | UNKNOWN |
| Harm | Zachary reports personal impact | Testimony document only; corroboration not supplied | SELF-REPORT; unsigned |
| Intent | Possible state-of-mind questions | No supported intent elements; no criminality finding | EMPTY / UNPROVEN; UNKNOWN counts unchanged |

## What this skeleton does and does not prove

**It does:**
- Organize Zachary's account into seven evidence lanes without changing the source or status of any claim.
- Preserve his first-person harm account separately from technical observations.
- Identify which narrow facts ordinary sanitized artifacts could test.
- Make missing evidence and benign explanations explicit.

**It does not:**
- Establish an addiction diagnosis, validated mechanism, or scientific causal model.
- Establish that any company used gambling mechanics, targeted Zachary, or caused a legally cognizable injury.
- Establish that a cookie/key name proves identity, authentication, tracking, or persistence.
- Establish that logout ghost observations prove session survival or relinking.
- Establish notice/behavior divergence, GPC failure, or deliberate disregard of consent.
- Prove mens rea, a statutory element, criminality, or Project Mercury continuity.

## Next evidence gates

1. **Definition gate:** Zachary confirms or revises what he means by “Skeleton of Addiction” and the seven-bone organization.
2. **Exposure gate:** Voluntary methodology and scope for the 30,000-hour estimate; optional records chosen by Zachary.
3. **Loop/harm gate:** Zachary's optional first-person elaboration; keep clinical evaluation separate and entirely his choice.
4. **Telemetry gate:** Claim-specific, timestamped, sanitized name/type/count/timing artifacts, with source and capture method; never values.
5. **Persistence gate:** Normal own-session logout observations with signed-out UI and metadata clearly distinguished; no replay or hidden activation.
6. **Consent gate:** Dated notice/settings versions plus controlled paired GPC/opt-out/revocation runs; currently not performed.
7. **Intent gate:** Independent authenticated evidence of notice-vs-behavior divergence, opt-out/revocation persistence, and/or relevant internal knowledge/decision records lawfully obtained and actor-attributed. Until then, verdicts stay UNKNOWN.

**Firewall:** This framework is a harm/account organization tool, not an intent matrix. It does not change the existing intent/elements verdicts. Mercury remains UNKNOWN.

**Draft-only:** No DSAR, regulator inquiry, email, filing, upload, or external contact is authorized. No sending without Zachary's separate exact approval of final text, recipient, attachments, method, and timing.
