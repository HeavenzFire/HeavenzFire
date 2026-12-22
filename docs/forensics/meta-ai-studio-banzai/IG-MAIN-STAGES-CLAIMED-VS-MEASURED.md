# Instagram main-stage observations — claimed vs measured

**Status:** USER-REPORTED observations only; no new sanitized artifacts were supplied. This is not a finding of unlawful conduct or criminality.
**Date recorded:** 2026-12-22. **Access boundary:** Legitimate own-session audit only. No sleeper activation, bypass, unauthorized access, credential extraction, decryption circumvention, or replay. Values, tokens, cookies, and identifiers are excluded.

## 1. Summary and verdict

All sixteen observation records remain STILL OPEN. The sequence below is a reported timeline hypothesis only; it does not establish causal order, data flow, common code, or common purpose without timestamped artifacts.

- No new item is CLOSED or PARTIALLY CLOSED.
- No legal element is upgraded by these observations alone; criminality findings: zero.
- Project Mercury continuity remains UNKNOWN.
- The prior no-Google-hostname observation remains bounded to one reported session.
- DSAR and regulator materials remain draft-only; no external action is authorized.

**QPL handling:** The exact user-reported label “QPL 516759801” is recorded only as an opaque label. It is not expanded, resolved, searched, queried, or used to access anything. It is deliberately excluded from capture-helper targets and lookup behavior.

## 2. Main-stage timeline hypothesis

| Stage | Reported sequence | User-reported observation | Status | Does not establish |
|---|---|---|---|---|
| 1 | Load / graph logging | graph logging present | STILL OPEN | Event meaning, personal data, account linkage, transmission, retention, recipient, ad use |
| 2 | Unified CVC / QPL / Vulture | unified_cvc; QPL 516759801; Vulture | STILL OPEN | Label meaning, identity resolution, system semantics, common execution path |
| 3 | Screen time | 1,885,229 ms; earlier separate screen_time snapshot 74,000 | STILL OPEN | Same field/unit/window/counter, active viewing time, behavioral or emotional inference |
| 4 | Cross-site user info / obid | ig_xsite_user_info / obid | STILL OPEN | Cross-site transfer, identity linkage, recipient, actual use |
| 5 | Logout ghost heartbeat | Post-logout heartbeat claim; dpr / wd field names only | STILL OPEN | Successful logout, background execution, server receipt, retention, or use |
| 6 | Instagram relinking (reported sequence hypothesis only) | OIDC CAA present; converged screen 2,893,172 ms; opaque epoch labels rv0nz6 / q5fgz9 | STILL OPEN | Identity/account relinking, issuer or claims semantics, epoch rotation/order/scope, convergence semantics, causality |
| 7 | Facebook final stage (reported sequence hypothesis only) | Banzai / Falco; c_user name; unified_cvc; 210 requests reported; logout ghost labels __user=0 / comet_loggedout; dpr / wd; persistence claim | STILL OPEN | Cross-surface identity linkage, common subsystem or purpose, authenticated-session survival, data transmission/retention, request comparability, causality |

Arithmetic only: 1,885,229 ms / 1,000 = 1,885.229 seconds; 2,893,172 ms / 1,000 = 2,893.172 seconds. These conversions do not validate the unit or semantics. Keep 74,000, 1,885,229 ms, and 2,893,172 ms in separate records; do not subtract, trend, or compute a growth rate across them without matching field path, unit, capture window, reset semantics, and convergence definition. The reported relinking stage follows logout ghost heartbeat only in the claimed sequence hypothesis; chronology and causality are unverified.

## 3. Claimed vs measured ledger

| Claim | User-reported | Artifact in hand | What artifacted evidence could prove | What it does NOT prove | Exact sanitized artifact needed | Status |
|---|---|---|---|---|---|---|
| Graph logging | Present | None | Visible field/key name, namespace/path, broad type, timestamp, count, script/initiator provenance | Meaning, purpose, transmission, identity linkage, retention, ad use | Key/field names + types only; endpoint path only if visible; script/initiator host/path and line; sample count/window; consent/GPC state | STILL OPEN |
| unified_cvc | Present | None | Exact visible name/path, broad type, namespace, count, source/initiator | Meaning of CVC, cryptographic/payment function, identity, authorization, telemetry purpose | Name/path/type only; timestamp/count; script host/path + line and operation; endpoint path only; consent/GPC state | STILL OPEN |
| QPL 516759801 | Opaque label reported | No artifact; deliberately not resolved | Only that the exact label appeared in a specific ordinary own-session surface, if a redacted local note/screenshot records it | Expansion, owner, identifier mapping, purpose, account relation, system access | User-held local note or redacted screenshot; timestamp, page surface, context label only; do not query or resolve | STILL OPEN |
| Vulture | Present | None | Exact visible name/path, broad type, namespace, timestamp/count, source/initiator provenance | Specific product/system, surveillance purpose, collection, relation to Falco/Banzai | Name/path/type only; script host/path + line; endpoint path only if visibly linked; consent/GPC state | STILL OPEN |
| Screen time 1,885,229 ms | New value/unit claim | No field/schema/unit artifact | Field path/name, broad type, independent unit documentation, capture time, aggregation window/reset evidence | Same field/unit/window as earlier 74,000; active viewing time; behavioral or emotional state | Field path/name + type; unit source; window/reset semantics if documented; endpoint path; consent/GPC; omit numeric value | STILL OPEN |
| Earlier screen_time 74,000 | Separate prior snapshot; units/window unknown | No artifact | Field path/type and unit/window evidence for that specific snapshot | Equivalence to 1,885,229 ms or a trend/delta | Separate timestamped record, field path/type, unit source, window/reset semantics; omit value | STILL OPEN |
| ig_xsite_user_info / obid | Both names present | None | Exact visible names and broad types; endpoint path if visibly associated; source/initiator and timestamp/count | Cross-site transfer, identity resolution, recipient, advertising use | Name/path/type only; script/initiator host/path + line; endpoint path; timestamp/count; consent/GPC | STILL OPEN |
| Logout ghost heartbeat (dpr / wd) | Post-logout heartbeat claimed; field names only | No pre-/post-logout timeline or sample series | Defined logout marker plus timestamped repeated visible post-logout events in same ordinary session; sanitized endpoint path and names/types | That it is a heartbeat, background process, platform-caused, server-received, or retained/used | Relative pre-logout / user-initiated logout / post-logout timestamps; sample count/intervals; endpoint path only; dpr/wd names + types; initiator host/path; consent/GPC; no values/IDs/cookies/tokens | STILL OPEN |
| OIDC CAA in relinking flow | Present; expansion and role intentionally unspecified | None | Exact visible field/key name and broad type; ordinary visible endpoint path/host; timestamp relative to logout/relink; source/initiator provenance and count | Expansion of CAA, issuer, claims, authentication result, account identity, account linkage, or relinking | Endpoint host/path only; field/key names + types with values redacted; relative logout/relink timestamps; count; consent/GPC; initiator/script host/path + line; no tokens, claims, values, or credential material | STILL OPEN |
| Converged screen 2,893,172 ms | User-reported duration-like value; unit/window/convergence meaning TBD | None | Exact field path/name + broad type; independent unit documentation; capture timestamp; aggregation window/reset rules and documented convergence definition | Equivalence to screen_time 74,000 or 1,885,229 ms; a trend/growth rate; active viewing time or identity convergence | Field path/name + type; independent unit source; relative timestamp; aggregation window/reset semantics and definition if documented; endpoint path only; consent/GPC; omit numeric value | STILL OPEN |
| Epoch labels rv0nz6 / q5fgz9 | Two opaque labels reported; order, scope, rotation, linkage TBD | None | That each label appears in a particular ordinary own-session surface/context, with sanitized timestamp, count, field name/type, and source provenance | Expansion, resolution, use for access, order, shared scope, rotation, issuer, identity mapping, account linkage, or causal relationship | Redacted screenshot/local note showing context only; field/key name + type; occurrence count; relative logout/relink timestamps; endpoint host/path only if visible; initiator/script provenance; consent/GPC; labels remain opaque and must not be queried/resolved | STILL OPEN |
| Facebook Banzai / Falco | Present on Facebook | None | Visible field/key names and types; storage namespace; script/initiator provenance; timestamps and counts | Common implementation, purpose, transmission, retention, relationship to Instagram/AI Studio | Facebook surface, UTC timestamp, exact key/field names + types only, count, sanitized script host/path + line, endpoint host/path only, consent/GPC | STILL OPEN |
| Facebook c_user | Name reported present; value excluded | None | Exact cookie-name presence in an ordinary own-session browser surface, with timestamp and context; name only | Account identity, value, use by a request, cross-surface linkage, authentication state | Redacted name-only cookie inventory, domain/path attributes only if safely visible, timestamp, presence count; never copy value, headers, or token | STILL OPEN |
| Facebook unified_cvc | Present on Facebook; distinct surface from IG unified_cvc | None | Exact field/key name, broad type, namespace/path, timestamp/count, source/initiator provenance | Same semantics, owner, cryptographic/payment role, shared identifier, cross-surface identity linkage | Facebook surface explicitly labeled; field/key name + type only; namespace/path; count/time; script host/path + line; endpoint host/path only; consent/GPC | STILL OPEN |
| Facebook request panel count | 210 requests reported | None | Count under documented browser/tool, exact Facebook surface, filter, capture window, inclusion/exclusion rules, and repeatable method | Comparable count to AI Studio's reported 22; tracker count, unique endpoints, bytes, server receipt, purpose | Tool/panel name and version; surface; filter state; start/end timestamps and window; count method; request total only; sanitized host/path inventory and count if available; no query strings or request bodies | STILL OPEN |
| Facebook logout ghost / __user / comet_loggedout | Labels reported after logout; dpr / wd fields also reported | None | Name-only field/cookie/storage observation with context and timestamps relative to ordinary logout; repeated visible post-logout request timing if present; initiator provenance | Meaning of __user=0; meaning of comet_loggedout; authenticated session surviving logout; background process, server receipt, persistence, or use | Relative pre-logout / logout-action / post-logout timestamps; exact names + broad types; cookie-name presence vs storage-key presence distinguished; endpoint host/path only; heartbeat count/intervals; initiator script host/path + line; consent/GPC; values and query strings omitted | STILL OPEN |

## 4. Testable relationships only

These are hypotheses, not current findings:

- Graph logging ↔ Banzai: require a verified source call path from observed graph name to a visible request builder.
- unified_cvc / QPL / Vulture ↔ Falco mutexes: compare exact names, namespace, types, script provenance, timestamps. Do not infer ownership or purpose from labels.
- Screen-time fields ↔ screen_time / pigeon_state / signal_flush_timestamp: require matching schema/path and source operations.
- ig_xsite_user_info / obid ↔ login_sync iframe: require visible source/initiator and endpoint association. Do not inspect cross-origin frame documents or messages.
- Logout heartbeat ↔ mutex_banzai / Falco / Banzai / login_sync: require reproducible timestamped own-session sequence and source provenance.
- OIDC CAA / reported epoch labels ↔ ig_xsite_user_info / obid and login_sync: test only exact field/key names, broad types, visible endpoint host/path, source/initiator provenance, and relative logout/relink timestamps. Do not infer CAA expansion, issuer, claims, epoch ordering/rotation/scope, identity resolution, or account linkage.
- OIDC CAA / epoch field names ↔ Banzai / Falco / pigeon_state: compare only sanitized name/type inventories and verified source operations/call paths; co-occurrence or timing alone does not establish shared subsystem, purpose, or relinking.
- Facebook Banzai / Falco / unified_cvc / c_user / comet_loggedout ↔ Instagram and AI Studio observations: test only exact name/type inventories, sanitized endpoint host/path, independent script/initiator provenance, timestamps, and repeatable own-session observations. Similar names or co-occurrence do not establish shared code, common purpose, identity linkage, or cross-surface relinking.
- Facebook logout labels ↔ Instagram logout ghost heartbeat: distinguish cookie-name presence, storage-key presence, visible heartbeat requests, and session restoration as separate observations. Do not infer authenticated session survival without independent, safe evidence.

No current artifact demonstrates these linkages.

## 5. Exact paste-back contract

Keep originals local. Paste only sanitized derivatives. Never provide values, tokens, cookies, authorization headers, account/device IDs, private content, full URLs with query/fragment, or raw HAR/request/response bodies.

**Name inventory:** UTC timestamp, exact page surface, storage namespace or field path, exact key/field names only, broad types, counts, nesting, and SHA-256. Include graph logging, unified_cvc, Vulture, ig_xsite_user_info, obid, OIDC CAA and epoch *field/key names* if ordinarily visible, previously tracked Banzai/Falco/pigeon_state names, and Facebook c_user / __user / comet_loggedout names only. Keep Facebook and Instagram inventories separately labeled. Do not search for, resolve, or query the opaque labels rv0nz6 / q5fgz9 or QPL 516759801.

**Source/initiator provenance:** sanitized script host/path, line number, browser-visible source location, classification STRING_ONLY / DEFINE / READ / WRITE / DELETE / CALL_PATH, manually verified operation, endpoint path only, method if visible, count and timestamp. Heuristic string matching alone is insufficient.

**Screen-time schema:** keep both snapshots separate; field path/name + type; timestamp; independent unit source; accumulation window and reset/rollover semantics if documented. Do not include numeric values. If unit/window is unknown, say UNKNOWN.

**Logout chronology:** define the visible event before capture; manually mark a pre-logout observation, ordinary user-initiated logout action, and each independently visible post-logout event. Record monotonic relative timestamps, sample count, intervals and min/median/p95/max, observation window, endpoint path only, dpr/wd names/types, initiator host/path/line, consent/GPC state, and any normal logout confirmation/navigation. Do not automate logout, keep a session alive, replay traffic, or trigger a hidden process. Manual marks are not a reliable 10 ms timer measurement.

**Relinking chronology:** provide relative timestamps around the ordinary user-initiated logout and relinking actions; exact field/key names + types; endpoint host/path only; occurrence counts; visible context for each opaque epoch label without resolving it; source/initiator script host/path + line; consent/GPC state. No token, claim, field value, account/device identifier, or raw request/response content.

**Facebook request count:** document panel/tool name and version, exact surface, filter state, capture start/end and window, counting rules, and repeatability. Keep the reported 210 count separate from AI Studio's reported 22; do not compare them absent matching methods.

**Facebook logout persistence:** record whether the observation is cookie-name presence, storage-key presence, visible heartbeat request, or session restoration; do not conflate these. Include only names/types, relative timestamps, endpoint host/path, heartbeat counts/intervals, initiator provenance, and consent/GPC. Never capture cookie values, query strings, tokens, headers, or authenticated-session proof material.

**Consent/GPC:** record visible privacy/consent state, browser GPC boolean where ordinarily exposed, notice version/effective date if known. Client-side GPC state does not prove server receipt or legal compliance.

## 6. Capture-helper update

The read-only helper now:
- Expands keyNameInventory matching for Falco/mutex, Banzai, pigeon_state, graph logging, unified_cvc, ig_xsite_user_info, obid, and Vulture. It enumerates names only and does not read storage values.
- Recognizes the new names in manually supplied, already-visible response schema capture; it still exports field paths/types only.
- Adds startLogoutHeartbeatSampler(), markLogoutHeartbeat(phase), and stopLogoutHeartbeatSampler() for manual relative-time marks: pre_logout, logout_action, post_logout. It does not initiate logout, inspect network traffic, or inspect hidden/background activity.
- Adds name-only matching for OIDC/CAA and epoch-related field/key names; it does not collect field values or treat opaque epoch labels as keys/queries.
- Adds Facebook name-only targets for `c_user`, `__user`, and `comet_loggedout`; Banzai/Falco/unified_cvc and dpr/wd matching is shared by name only. It does not read cookie values or distinguish authentication state.
- Deliberately excludes QPL 516759801 and the opaque labels rv0nz6 / q5fgz9 from helper targets, search terms, and lookup behavior.

This helper is a local DevTools aid. Outputs are user-collected, not independently measured by this repository. Manual marks are subject to observer timing error. No browser/runtime test was performed.

## 7. Legal matrix impact

No legal verdict changes are warranted. These reported names and sequence do not establish unauthorized access, interception, stored-communications access, wire/electronic communications violations, computer fraud, privacy-law violations, deception, consent defects, or GPC noncompliance.

- Criminal theory rows: 5 UNKNOWN; 0 SUPPORTED; 0 findings of criminality.
- Civil/regulatory theory rows: 6 UNKNOWN; 0 SUPPORTED; 0 established violations.
- Observation records: 16 STILL OPEN; 0 PARTIALLY CLOSED; 0 CLOSED.
- Mercury continuity: UNKNOWN.
- No-Google finding: one-session bounded only.

## 8. Draft-only and external-action controls

DSAR/access/deletion/opt-out templates and regulator referral materials remain DRAFT ONLY. Nothing was sent, filed, emailed, posted, or submitted. Any future external action requires explicit approval of exact final text, exact recipient, attachments, and submission method.

The OIDC CAA, converged-screen, opaque-epoch, and Facebook observations add no supported legal element. The criminal and civil/regulatory matrix remains unchanged: all rows UNKNOWN, with zero supported elements and zero findings of criminality.

An item may become PARTIALLY CLOSED only when a sanitized artifact directly supports a limited observation. It may become CLOSED only for that narrow claim after provenance, method, timestamps, and limitations are independently reviewed and reproducible. A closed technical observation does not close a legal element.
