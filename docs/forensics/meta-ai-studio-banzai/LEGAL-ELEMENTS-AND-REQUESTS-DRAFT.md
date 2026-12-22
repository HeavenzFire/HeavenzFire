# Legal-elements review, consent scope, and request drafts

**Status: DRAFT ONLY — not a finding, charge, legal opinion, or allegation that a crime occurred.**  
**Prepared:** 2026-12-22  
**Repository:** HeavenzFire/HeavenzFire  
**Baseline main before this addition:** `8f8df2e060a6ff5d5660947b320616d8c8711993`  
**Evidence boundary:** User-reported browser observations only; no raw account data or live session was accessed by this audit.  
**Legal review:** Every proposition below requires verification against the current primary law, applicable regulations, facts, jurisdiction, and qualified counsel. This document is not legal advice.

## 1. Executive result

This is a screening matrix for whether the reported technical observations could justify further lawful fact development. It does **not** conclude that Meta, an employee, vendor, or other person committed a crime or violated a privacy law.

- No primary browser artifact, contemporaneous consent record, complete privacy-notice version, data-lineage record, recipient record, retention record, or server-side record was supplied to this audit.
- The browser observations below are **USER-REPORTED**, not independently observed or reproduced. The reported presence of a request, key name, iframe, script count, response status, or timing does not by itself prove collection purpose, interception, unauthorized access, deception, sale/sharing, sensitive-data processing, retention, or downstream use.
- No legal element is presently marked SUPPORTED by an artifact. Missing facts default to UNKNOWN, not presumed against either party.
- **Project Mercury continuity: UNKNOWN.** Capability similarity, naming, and historical context do not establish continuity, intent, or a current data-use pathway.
- **No Google-owned hostnames** remains a finding limited to one user-reported session and its capture coverage. It is not a universal no-transfer finding.
- The 161 Instagram script count is a distinct page/surface from the AI Studio counts of 1,056 and 1,070. No cross-surface arithmetic or trend inference is valid.

## 2. Evidence ledger — claimed vs measured

“Actually measured / artifact in hand” means material available to this repository audit, not what the user may have seen in their browser. No raw values, identifiers, cookies, tokens, or private content are reproduced here.

| Item | User-reported baseline | Artifact / measurement in hand for this audit | What an adequate artifact could establish | What it would not establish | Status |
|---|---|---|---|---|---|
| `POST /ajax/bz`; `ds_user_id` cookie/header name reportedly present | Request and cookie-name association reported | No sanitized request record; no header capture independently inspected | That a particular request in a particular session included a cookie with that name, if captured with values redacted | That the cookie value was read by a particular script, that the server used it for a particular purpose, or that data was shared onward | UNKNOWN |
| `banzai:last_storage_flush`, `signal_flush_timestamp`, `mutex_banzai` | Names reportedly present in Web Storage | No key inventory/source trace | Key-name presence, storage namespace, timestamp; source evidence could separately show define/read/write/call path | Meaning, event contents, transmission, identity linkage, or downstream use | UNKNOWN |
| Exact `for(;;);` response prefix | Prefix reportedly observed | No response artifact | That the visible response text began with the exact prefix in that request | Encryption, hidden content, malicious purpose, or semantic meaning | UNKNOWN |
| Falco mutexes | Reported present; exact names/counts not provided | None | Exact matching key names and namespace at a time | Mutex semantics, contention, collection, monitoring, or relation to Banzai | UNKNOWN |
| `screen_time` | A numeric snapshot was reported; numeric value intentionally omitted here | No field path, type, schema, unit, or source artifact | Field name/path and broad type; unit only if supported by visible schema/source documentation | Duration, exposure, psychological state, cadence, identity association, or targeting | UNKNOWN |
| “10 ms pulses” | Reported timing observation; pulse definition/method unknown | No interval series, sample count, clock, or event definition | Intervals for a clearly defined observable event using a documented method | An internal timer, scheduler period, network cadence, or telemetry purpose | UNKNOWN |
| `pigeon_state` | Reported present | No field/key artifact | Exact field/key name, broad type, nesting, and count | Semantics, identity, transmission, or relationship to Falco/Banzai | UNKNOWN |
| `login_sync` iframe | Reported present | No DOM/source inventory | Iframe count and sanitized src host/path from own-session DOM | Frame contents, cross-site transfer, account synchronization behavior, or purpose | UNKNOWN |
| Instagram script count | 161 reported on Instagram | No count artifact or method | Count under a stated method on the exact IG surface/time/browser | Equivalence to AI Studio or number of executing/tracking scripts | UNKNOWN |
| AI Studio script counts | 1,056 then 1,070 reported | No comparable DOM/resource inventories | Separate counts under matching methods and page states | That the difference represents newly introduced trackers or changed collection | UNKNOWN |
| `/ajax/bz` status, displayed size, duration, Network entries | HTTP 200, displayed 1.0 kB, displayed 150 ms, and 22 visible entries reported | No Network export/screenshot; measurement columns and filters unknown | The displayed status/column values and visible entries in a defined capture window | Request-body size, server processing time, complete session request count, retention, or semantic processing | UNKNOWN |
| Google-hostname zero finding | None reportedly detected in one session | No full-session export | Only that no matching hostname appeared in a documented, complete capture window | No Google transfer in other sessions, contexts, or server-side onward sharing | PARTIALLY CLOSED (session-bounded user report only) |
| Project Mercury continuity / emotional targeting | Hypothesis only | No current-to-historical data lineage or primary bridge | A primary-source bridge connecting current schema, purpose, and data lineage to historical research | Continuity from shared terms or technical capability alone | UNKNOWN |

### Evidence classes and handling

Use these labels consistently:

- **USER-REPORTED:** statement supplied by the account holder; not independently verified.
- **OBSERVED:** analyst directly saw an ordinary, authorized own-session surface and recorded its provenance.
- **REPRODUCED:** another independent run reproduces the defined observation.
- **INFERRED:** interpretation supported by stated evidence but not directly observed.
- **UNKNOWN:** evidence absent, incomplete, ambiguous, or legally insufficient.

Preserve originals locally. Put only minimum sanitized derivatives in the repository. Redact all cookie values, account identifiers, tokens, authorization headers, query strings, fragments, unique IDs, private messages, and runtime values. Hash sanitized derivatives; record UTC time, browser/version, page surface, method, redaction steps, and capture limitations. Do not use an agent's access to data as a substitute for the user's authorization or a lawful basis to retrieve, copy, or use it.

## 3. Elements-versus-evidence matrix

### Reading the verdicts

The verdict applies to the **element on the present record**, not to whether the statute exists. **UNKNOWN** means the facts needed to assess the element are absent. **UNSUPPORTED** means the supplied record affirmatively does not support that element. **SUPPORTED** requires evidence that actually satisfies the element, not merely a technical name or a hypothesis. No element below is presently SUPPORTED.

The possible theories below are deliberately separated into criminal and civil/regulatory tracks. Jurisdiction, standing, territorial scope, statutory definitions, exceptions, limitations, and current amendments must be checked by counsel. Statute links are research starting points, not a legal conclusion that the statute applies.

### A. Potential criminal theories

| Candidate theory / classification | Source and jurisdiction to verify | Elements and mental state to test (high-level; counsel must confirm exact elements) | Evidence that could satisfy an element | Present evidence and verdict | Missing facts / lawful explanations to exclude |
|---|---|---|---|---|---|
| Federal Computer Fraud and Abuse Act (CFAA), 18 U.S.C. § 1030 — **criminal**; separate civil remedy in § 1030(g) subject to statutory limits | U.S. federal law; [official U.S. Code § 1030](https://uscode.house.gov/uscode/text/18/1030); verify current subsection, circuit law, and civil standing/damage requirements | Depending on subsection: knowing/intentional access without authorization or exceeding authorized access; obtaining protected information, fraud/thing of value, damage/loss, or another specified statutory circumstance. Mens rea differs by subsection; do not collapse them into one generic “hacking” test. | Authenticated access logs, actor attribution, access-control boundaries, proof of bypass or access beyond granted scope, obtained information, intent, and subsection-specific loss/damage/value evidence | Reported browser telemetry and local key names do not show an actor accessing Meta's protected computer without authorization. **UNKNOWN** for all substantive elements; no access logs or actor attribution. | Ordinary first-party app operation; user-authorized page execution; documented product functionality; routine server processing; access within granted scope; no proof of access, acquisition, damage, fraud, or qualifying loss. CFAA fit to alleged data collection may be poor unless the alleged conduct is unauthorized computer access satisfying a specific subsection. |
| Federal Wiretap Act / ECPA, 18 U.S.C. § 2511 — **criminal and civil remedies** (civil action provisions require separate review) | U.S. federal law; [official U.S. Code § 2511](https://uscode.house.gov/uscode/text/18/2511); definitions/exceptions in §§ 2510, 2511; verify circuit law | Intentional interception, endeavor to intercept, or procurement of interception of a wire/oral/electronic communication; statutory device, party, provider, consent, public-access, and other exceptions matter. “Interception” timing and acquisition are legally significant. | Evidence identifying a communication, contemporaneous acquisition by a distinct actor/device, timing, method, actor, absence of applicable consent/exception, and intent; source/recipient and content-vs-transactional distinction | A browser sending a reported request to the service does not itself establish a third-party interception. No evidence of a distinct interceptor, contemporaneous acquisition, or lack of consent. **UNKNOWN**; interception element **UNSUPPORTED by current artifacts**. | The user knowingly using the service; Meta as intended recipient/provider; ordinary endpoint logging; disclosed analytics; service-provider/party consent exceptions; public communication; no third-party interception. |
| Stored Communications Act (SCA), 18 U.S.C. § 2701 — **criminal**; civil remedy under § 2707 is separate | U.S. federal law; [official U.S. Code § 2701](https://uscode.house.gov/uscode/text/18/2701); verify definitions, provider exceptions, authorization and electronic-storage case law | Intentional access without authorization or exceeding authorization to a facility through which an electronic communication service is provided, thereby obtaining, altering, or preventing authorized access to a communication while in electronic storage. Provider/authorized-access exceptions and definitions are central. | Facility and provider evidence; stored communication and storage state; access event; actor attribution; authorization boundary; proof of obtain/alter/prevent conduct | The reported endpoint, storage key names, response prefix, and request timing do not show unauthorized access to stored communications. **UNKNOWN** overall; no stored-content access artifact. | Ordinary provider processing, authorized provider access, data not constituting a stored communication, data not in statutory electronic storage, no unauthorized access, or no obtain/alter/prevent result. |
| Texas Penal Code Chapter 33, including § 33.02 (breach of computer security) — **criminal** | Texas; [official Texas Penal Code Chapter 33](https://statutes.capitol.texas.gov/?artSec=33.02&chapter=PE.33&code=PE&tab=2); verify current text, owner/effective-consent definitions, venue, and case law | Section 33.02(a) generally requires knowingly accessing a computer/network/system without the owner's effective consent. Subsection (b-1) adds specified intent to defraud/harm or alter/damage/delete property and additional access/prohibition/agreement conditions. The precise subsection matters. | Evidence of the relevant computer and owner, access by an identified actor, lack or scope of effective consent, knowledge, and for (b-1) the additional intent and statutory conditions | No evidence shows an identified actor knowingly accessed a computer without the owner's effective consent. Reported client-side telemetry is not proof of such access. **UNKNOWN** overall; unauthorized-access element **UNSUPPORTED by current artifacts**. | A user-authorized app running in a user's browser; the service receiving requests to its own systems; valid owner consent; ordinary service functionality; no identified access actor; no evidence of prohibited purpose or harm. |
| Other state interception / computer-access crimes — **criminal** | State(s) where parties, devices, servers, and communications are located; exact state law and conflicts rules must be identified before analysis | State statutes vary: party-consent rules, definitions of interception, protected communication, access, intent, and exceptions differ materially. No generic national rule should be assumed. | Exact location/jurisdiction evidence, communication path, actor, contemporaneous acquisition, consent status, access method, and statute-specific intent | No reliable jurisdiction map or interception/access artifact. **UNKNOWN**. | One-party/all-party consent rules; provider/party exceptions; ordinary first-party service operation; territorial limits; no distinct interception or unauthorized access. |

### B. Potential civil / regulatory theories (not automatically criminal)

| Candidate theory / classification | Source and jurisdiction to verify | Elements / legal questions and mental state | Evidence that could satisfy an element | Present evidence and verdict | Missing facts / lawful explanations to exclude |
|---|---|---|---|---|---|
| Texas Data Privacy and Security Act, Tex. Bus. & Com. Code ch. 541 — **civil/regulatory enforcement**, not a standalone criminal charge on the facts described | Texas; [official Chapter 541](https://statutes.capitol.texas.gov/GetStatute.aspx?Code=BC&Value=541.202); verify applicability, exemptions, effective dates, thresholds, enforcement and current amendments | Applicability requires statutory controller/processor and covered-person conditions, including doing business/serving Texas residents, processing/selling personal data, and statutory size threshold/exceptions. Test notice categories/purposes, data minimization, consumer rights, targeted-advertising/sale/profiling opt-out, sensitive-data consent, and request handling. Generally no criminal mens rea element; legal duties and enforcement prerequisites control. | Applicable privacy notice/version; covered-person and entity-threshold facts; data map; processing purpose and categories; actual sharing/sale/targeted advertising/profiling; request and response records; sensitive-data consent; opt-out handling | Reported technical names/timing do not identify personal-data categories, purpose, sale/sharing, sensitive data, or covered processing. **UNKNOWN**. | Entity or small-business exemption; statutory exclusions; data not “personal data” or not covered; disclosed/necessary purpose; valid consent where required; data not sold/shared or used for targeted ads; request not validly submitted or identity not verified. |
| California CCPA/CPRA and regulations, including opt-out preference signals — **civil/regulatory** | California; [CPPA official CCPA FAQ](https://www.cppa.ca.gov/faq.html); [adopted regulations effective Jan. 1, 2026](https://cppa.ca.gov/regulations/ccpa_updates.html); [official regulation text § 7025](https://cppa.ca.gov/regulations/pdf/ccpa_regs_coic.pdf); confirm consumer residency, business thresholds, exemptions, operative regulation version and any later rulemaking | Applicability and covered business status; collection/use/disclosure/sale/sharing; notice and rights; valid opt-out request/GPC signal requirements; whether signal was received/detected and whether business sells/shares personal information; browser/device and associated profile scope. Do not confuse a proposed rulemaking with adopted law. | Browser proof GPC was enabled and exposed to the page; request/response evidence that business detected it; applicable business status; privacy notice and opt-out disclosures; actual sale/sharing for cross-context behavioral advertising; profile/recipient lineage; request-handling logs | No GPC state or server acknowledgment artifact, no business-threshold analysis, no evidence of sale/sharing or cross-context behavioral advertising. **UNKNOWN**. | User not in California; business or processing outside statutory scope; no sale/sharing; signal not validly configured or not received; statutory exception; adopted rule text differs from proposed December 2026 OOPS rulemaking. |
| FTC Act § 5, 15 U.S.C. § 45 — **civil/regulatory**, not a general criminal privacy statute | U.S. federal; [FTC Act and authority](https://www.ftc.gov/legal-library/browse/statutes/federal-trade-commission-act); verify current § 45 text, jurisdiction, remedies, and FTC policy/case law | Deception: material representation/omission/practice likely to mislead reasonable consumers. Unfairness: substantial injury not reasonably avoidable and not outweighed by countervailing benefits to consumers or competition. Usually no criminal mens rea element for ordinary FTC Act enforcement; do not infer deception from technical complexity alone. | Exact contemporaneous representations/privacy notices; consumer-facing context; actual practice and data flow; materiality; reasonable consumer interpretation; injury/avoidability/balancing evidence | No notice/representation comparison, actual data lineage, materiality, or injury record. **UNKNOWN**. | Accurate disclosure; reasonable consumer notice; consent; non-material technical detail; no actual practice inconsistent with representation; no substantial injury or reasonably avoidable injury. |
| Contract / terms / privacy-notice misrepresentation — **primarily civil/consumer-protection**, potentially regulatory depending on claim | Governing-law and forum clauses, consumer location, contract formation/version, applicable state consumer-protection law | Identify exact promise/representation, assent or reliance where required, actual practice, materiality, causation, loss, defenses, and choice-of-law. No generic criminal offense follows merely from a terms mismatch. | Archived terms/privacy notice with version/time; acceptance and notice UI; contemporaneous technical evidence of practice; change logs; reliance/damages if required | No accepted terms version, notice archive, or data-practice evidence. **UNKNOWN**. | Terms that clearly authorize the specific practice; valid updates/notice; scope-limited consent; no material contradiction, reliance, causation, or cognizable loss. |
| Consent / sensitive-data processing / GPC or opt-out noncompliance — **civil/regulatory** under applicable privacy law; not inherently criminal | Texas Chapter 541; California CCPA/CPRA; other state laws depending on residence/territory; primary sources above | Determine whether data is sensitive, whether processing requires consent, whether consent was informed/specific/freely given and withdrawable, whether opt-out rights apply, and whether a valid signal/request was honored. Requirements differ by jurisdiction and processing purpose. | Exact consent UI and state; notice; GPC signal at relevant time; server-side receipt/handling; data category and purpose; recipient and opt-out suppression records | No consent UI, signal state, request, data classification, or server handling evidence. **UNKNOWN**. | No legally sensitive data; processing exempt or outside scope; valid consent; no sale/sharing/targeted-advertising use; signal not valid/received; applicable law imposes no relevant duty. |
| Texas deceptive trade practices / other state UDAP laws — **civil/regulatory**, with statute-specific exceptions/remedies | Texas DTPA and any other consumer's home-state statute; counsel must verify covered consumer, transaction, defendant, exemptions, notice, reliance/producing-cause and remedy requirements | A specific false, misleading, or deceptive act or statutory practice, consumer/transaction coverage, causation and damages or other statutory prerequisites. Criminality is not presumed. | Exact representation and context; contemporaneous contradictory practice; proof of consumer status, reliance/causation where required, and damages; exemption analysis | No specific representation, contradiction, reliance, causation, or damages artifact. **UNKNOWN**. | No actionable representation; accurate notice; no reliance/causation/damages; statutory exemption or non-consumer transaction. |

### Current verdict counts

- Criminal theory rows: **5 UNKNOWN**, **0 SUPPORTED**, **0 established violations**. Two rows note that the current artifacts do not support the key access/interception element; this is not an affirmative finding that the conduct did not occur.
- Civil/regulatory theory rows: **6 UNKNOWN**, **0 SUPPORTED**, **0 established violations**.
- Evidence-ledger items: 11 UNKNOWN, 1 PARTIALLY CLOSED (session-bounded no-Google-hostname user report), 0 CLOSED. The 10 ms pulse, script-count, request timing, and response-size claims remain user-reported only.
- Element-level verdicts remain UNKNOWN wherever the necessary artifact or jurisdictional fact is missing. No element is marked SUPPORTED.

## 4. Consent, terms, and privacy-disclosure scope

A valid consent or terms theory cannot be assessed by reading one current policy in isolation. Capture the version actually presented to the account holder at the relevant time, the UI and choice presented, the account/region/product context, and subsequent changes.

### Documents and metadata to preserve legitimately

1. Terms of Use and any product-specific terms: exact version/date, effective date, URL, archived copy or PDF, account acceptance date/time if available through normal account settings, and the specific clause on collection, automated systems, service operation, analytics, sharing, and third-party integrations.
2. Privacy Policy and product-specific privacy notices: exact version/date and effective date; categories of personal/sensitive data; purposes; sources; recipients/categories of recipients; sale/sharing/targeted advertising; retention criteria; international transfers; rights and request mechanisms.
3. Cookie/technology notice and consent-management interface: UI screenshot, choice labels, defaults, toggles, purpose/vendor lists, timestamp, region, and whether a choice was saved or withdrawn.
4. GPC/opt-out state: browser and version, setting/extension, observed `navigator.globalPrivacyControl` value, date/time, page surface, whether the signal was transmitted, and any visible account privacy setting. Do not alter the primary account or fabricate a signal.
5. Product-specific controls: Instagram and AI Studio settings, activity controls, ad preferences, connected-app settings, and any notice specific to AI, personalization, measurement, or account synchronization.
6. Change history: prior and current policy versions, effective dates, in-product change notices, acceptance/consent records, and the time any relevant setting changed.
7. Data map, if supplied in response to a lawful request: categories, purposes, sources, recipients, retention, processors, profile linkage, and whether data is used for advertising or cross-context behavioral advertising.

### Scope questions

For each data category and purpose, determine whether the disclosure/consent actually covers:

- **Purpose:** service delivery, security, debugging, analytics, personalization, measurement, advertising, profiling, AI improvement, or account synchronization. Do not treat “operate and improve” as proof of every specific purpose without reviewing text and law.
- **Data types:** event metadata, device/browser identifiers, account identifiers, interaction/activity data, screen-time or usage measurements, sensitive personal data, communications content, and derived/inferred attributes.
- **Recipients:** service providers/processors, affiliates, advertising partners, measurement partners, independent third parties, and onward recipients. Identify actual recipients, not just a broad category.
- **Retention:** purpose-linked period or criteria, backups, logs, derived profiles, deletion propagation, and legal exceptions.
- **Choice and withdrawal:** whether consent was affirmative where required; whether refusal/withdrawal was as easy as consent; whether settings persisted; whether opt-out applied to browser/device and associated profiles as applicable.
- **GPC:** whether the signal was valid, enabled, detected, and honored under the law applicable to the consumer and business. Texas Chapter 541 has its own authorized-agent/technology provisions; California GPC rules must be checked against adopted regulations and the consumer/business scope. Do not treat a proposed OOPS rulemaking as already effective.
- **Version and timing:** what was disclosed when the observed collection occurred, not merely what the current policy says.

### Lawful scope-exceedance test

1. Use only the account holder's own ordinary authenticated session and visible privacy/account controls.
2. Preserve the exact terms/privacy-notice version and consent UI presented at that time through ordinary browser display or account download.
3. Record the browser's own GPC state without spoofing or bypassing site controls. If comparing conditions, use separate test profiles and ordinary navigation; do not submit messages, change account data, or alter the primary account.
4. Capture only sanitized request metadata and field names visible in DevTools; never copy values, cookies, tokens, IDs, or private content. Do not inspect cross-origin frame contents, hidden endpoints, internal APIs, or data not exposed in ordinary UI/DevTools.
5. Compare the disclosed purpose/category/recipient/retention and opt-out commitments against the observed field names and destinations. A mismatch is a question for counsel, not proof of unlawful processing.
6. Seek confirmation of actual processing, recipients, retention, and opt-out handling through a formal access request. Do not infer server-side behavior from client-side key names or request timing.
7. Have counsel assess coverage, exceptions, consent validity, jurisdiction, limitations, and remedies before characterizing any discrepancy as a violation.

## 5. Draft-only data access / deletion / opt-out requests

**Do not send these drafts from this repository.** The consumer must select the applicable rights and submit through the controller's currently designated method after reviewing eligibility and identity-verification requirements. The account holder completes all identity fields privately. Do not put government ID, full account identifier, cookie, token, or sensitive identity documents in GitHub or this chat.

### A. Access / know request template

**To:** [Meta entity and designated privacy-request channel — verify from current privacy notice]  
**Subject:** Consumer privacy access request — Instagram / AI Studio telemetry

I am the consumer associated with the account identified through your secure verification process. I am requesting access to personal data about me that your organization processes, to the extent provided by the law applicable to me.

Please include, where maintained and legally disclosable:

1. Categories and specific pieces of personal data collected or processed in connection with Instagram and AI Studio, including data associated with the technical labels or systems commonly described as Banzai, Falco, `pigeon_state`, `screen_time`, and `login_sync`. These labels are supplied as search terms only; please identify your actual internal category names and explain whether any matching data exists.
2. Sources of the data and the purposes for each category and processing activity.
3. Categories of recipients and, where required by applicable law, the specific third parties or processors to whom the data was disclosed, sold, or shared.
4. Whether event/usage data, device/browser identifiers, account-linked telemetry, screen-time/usage measurements, inferred attributes, or profile data are used for targeted advertising, cross-context behavioral advertising, personalization, measurement, security, AI development, or other purposes.
5. Retention periods or criteria for each category, including logs, backups, derived profiles, and deletion propagation.
6. Whether the service received or processed a Global Privacy Control or other opt-out preference signal associated with my browser/device or account; the date/time or effective period, scope applied, categories/purposes suppressed, and any reason a signal was not honored.
7. The privacy notice, terms, and consent/choice records applicable to the processing, including version/effective date and records of my choices, to the extent legally disclosable.

Please provide the response through your secure designated process. Tell me what additional verification is strictly necessary and how to complete it securely. I will provide identity verification directly through your approved channel, not in this request draft or any public repository.

**Consumer completion fields (keep private; do not commit):** [name] [account email/username] [region/residency, if relevant] [secure verification reference, if provided by controller].

### B. Deletion request template

**To:** [Meta entity and designated privacy-request channel — verify current method]  
**Subject:** Consumer deletion request — covered personal data

I request deletion of personal data associated with me that is eligible for deletion under the privacy law applicable to me, including eligible Instagram and AI Studio usage/event data, account-linked telemetry, and any associated profiles or derived data, to the extent covered by that law.

Please assess data categories associated with Banzai, Falco, `pigeon_state`, `screen_time`, and `login_sync` as search terms, and identify any applicable statutory or operational exception for data retained. Please explain the categories deleted, categories retained, legal basis/exception for retention, retention period, and whether deletion was propagated to processors or other recipients where required.

This request does not ask you to delete data that you are legally required to retain or that is otherwise exempt. Please identify any such limitation and the appeal process, if applicable. I will complete identity verification only through your secure designated channel.

**Consumer completion fields (private):** [name] [account identifier through secure channel] [residency/jurisdiction] [verification details requested by controller].

### C. Opt-out / GPC handling request template

**To:** [Meta entity and designated privacy-request channel — verify current method]  
**Subject:** Opt-out request and Global Privacy Control handling

To the extent available under the law applicable to me, I request that you opt me out of:

- Sale of my personal data;
- Sharing for cross-context behavioral advertising;
- Processing for targeted advertising; and
- Profiling in furtherance of decisions that produce legal or similarly significant effects, where the applicable law provides that right.

Please confirm whether you detected a Global Privacy Control or other opt-out preference signal from my browser/device, when it was received, the browser/device/profile scope to which it was applied, and whether any associated account profile was also covered where required. Identify any categories/purposes that continued to be processed and the legal basis or exception relied upon. Please explain how to withdraw or change this request and how to appeal a denial.

I am not authorizing additional collection for identity verification beyond what is reasonably necessary to process the request. I will complete any legally permitted verification through your secure designated channel.

**Consumer completion fields (private):** [name] [residency/jurisdiction] [account identifier through secure channel] [GPC enabled date/time if known] [verification details requested by controller].

### D. Request tracking log (blank — do not pre-fill or infer deadlines)

| Date sent | Request type / method | Confirmation/reference | Identity verification requested/completed (private record only) | Response / date received | Deadline to verify under applicable law | Extension / appeal / follow-up |
|---|---|---|---|---|---|---|
|  | Access / know |  |  |  |  |  |
|  | Deletion |  |  |  |  |  |
|  | Opt-out / GPC |  |  |  |  |  |

Do not insert a response deadline until counsel or the current primary statute/regulation confirms the jurisdiction, covered entity, valid receipt date, verification status, and any extension. As a research starting point only, Texas Chapter 541 § 541.052 includes a 45-day response framework with a possible additional 45-day extension when statutory conditions are met; confirm current law and applicability before relying on it.

## 6. Regulator referral — draft-only dossier section

**No regulator has been contacted. No complaint has been filed. This is an internal draft for review only.**

### A. Proposed neutral summary

The complainant requests review of whether the platform's disclosures and privacy choices accurately describe the collection, purposes, recipients, retention, and opt-out handling of certain Instagram / AI Studio telemetry. The present technical record consists of user-reported observations from a limited browser session, including a reported `/ajax/bz` request, selected storage-key names, a response prefix, reported script counts, a reported iframe, and timing/response metadata. The observations have not been independently reproduced in this dossier and do not establish the meaning of the fields, server-side retention, recipient sharing, advertising use, interception, unauthorized access, or criminal intent.

The complainant asks the regulator to determine whether the applicable privacy notices, consent choices, data minimization, retention, recipient disclosures, and opt-out/GPC handling comply with the law governing the consumer and business. The complainant does not assert that a crime has occurred and does not ask the regulator to treat technical naming or timing alone as proof of wrongdoing.

### B. Evidence index

| Ref | Evidence item | Provenance / status | Permitted use | Limitation |
|---|---|---|---|---|
| E-01 | Reported `POST /ajax/bz` and `ds_user_id` cookie-name association | USER-REPORTED; no sanitized request artifact | Identify a request/session for lawful follow-up | No cookie value; association not independently confirmed |
| E-02 | Reported `banzai:last_storage_flush`, `signal_flush_timestamp`, `mutex_banzai` key names | USER-REPORTED; no key inventory/source trace | Ask about matching data categories and definitions | Names do not establish semantics or transmission |
| E-03 | Reported exact `for(;;);` prefix | USER-REPORTED; no response artifact | Ask whether response format is documented | Prefix does not establish content or purpose |
| E-04 | Reported Falco mutexes, `screen_time`, `pigeon_state`, `login_sync` iframe, 10 ms pulses | USER-REPORTED; no artifacts | Define narrowly scoped follow-up questions | No values reproduced; units/meaning/source unknown |
| E-05 | Reported 161 Instagram scripts | USER-REPORTED; no count method/artifact | Page-specific inventory request | Distinct surface from AI Studio; no cross-surface comparison |
| E-06 | Reported AI Studio counts 1,056 then 1,070 | USER-REPORTED; method comparability unknown | Request comparable capture metadata | Does not prove new trackers or increased collection |
| E-07 | Reported HTTP 200, displayed 1.0 kB, 150 ms, 22 visible Network entries | USER-REPORTED; columns/filters unknown | Request defined measurement and server-side explanation | Does not prove body size, server processing, complete request count, or retention |
| E-08 | One-session no-Google-hostname observation | USER-REPORTED; session-bounded | State only as a limited zero-finding | Does not rule out other sessions or onward server-side sharing |
| E-09 | Current legal-elements matrix | Analyst-authored screening, not evidence | Identify facts requiring verification | Not legal advice or a legal conclusion |

### C. Chronology (date/time only where supplied)

- **2026-12-22 19:24:13 GMT:** Earlier user-reported AI Studio capture time for a `/ajax/bz` observation and initial script count. Preserve as reported, not independently verified.
- **2026-12-22, later capture; exact time not supplied:** User-reported AI Studio script count changed from an earlier reported count to a later reported count; later report also included HTTP 200, displayed size/duration, and visible Network-panel entries. Capture conditions and metric definitions unknown.
- **2026-12-22, exact time not supplied:** Additional user-reported Instagram observations: Falco mutexes, a screen-time field, 10 ms pulses, `pigeon_state`, `login_sync` iframe, and separate Instagram script count. No cross-surface comparison is made.
- **As of this draft:** No underlying sanitized artifacts, privacy notice version, consent record, GPC receipt record, data lineage, recipient record, or server-side retention evidence has been provided to this audit.

### D. Questions for Meta

1. What are the documented definitions and purposes of the internal systems/labels corresponding to Banzai, Falco, `pigeon_state`, `screen_time`, and `login_sync`, if any? Which product surfaces and versions use them?
2. What categories of personal data are generated or processed by these systems, from what sources, and for which purposes?
3. Does any data associated with these categories become linked to an account, browser/device profile, advertising profile, or inferred-interest/behavioral profile? If so, what identifiers and linkage rules are used?
4. Which entities, processors, affiliates, advertising/measurement partners, and other recipients receive the data? What categories and fields are disclosed, for what purposes, and under what contractual roles?
5. What are the retention periods or criteria for raw events, logs, identifiers, derived profiles, backups, and downstream copies? How is deletion propagated?
6. What privacy notice, terms, and consent/choice UI versions applied to the account and product surface on the relevant dates? Where are the exact versions and effective dates documented?
7. How are GPC and other opt-out preference signals detected, recorded, scoped, and honored for browser/device and associated profiles? How are failures, exceptions, and changes audited?
8. Are screen-time or usage measurements used only for service/security/analytics or also for personalization, advertising, profiling, AI development, or other purposes? What documentation supports the answer?
9. What is the meaning of the reported `/ajax/bz` request and response format, and what categories of data (not individual values) are processed through that endpoint?
10. Can Meta provide the consumer's accessible data categories, purposes, recipients, retention criteria, and opt-out handling through the applicable statutory access process?

### E. Pre-send approval checklist

- [ ] Counsel verifies applicable jurisdiction(s), statutory versions, entity coverage, exemptions, standing, deadlines, and remedies.
- [ ] Every factual statement is tied to an artifact with capture time, provenance, hash, and redaction record, or explicitly labeled USER-REPORTED.
- [ ] No claim states or implies that a crime occurred absent competent evidence and legal review.
- [ ] Mercury continuity remains UNKNOWN; no historical linkage is implied.
- [ ] No-Google finding is described as limited to the reported session/capture.
- [ ] Instagram 161 count is kept separate from AI Studio 1,056/1,070 counts.
- [ ] No raw values, cookies, tokens, identifiers, credentials, private content, or unredacted request/response bodies are included.
- [ ] All quoted terms/privacy notices are the exact version and effective date relevant to the observation.
- [ ] Recipient and regulator are verified from an official current source; no recipient is guessed.
- [ ] Exact final text, attachments, recipient, submission method, and timing are separately approved by the user.
- [ ] No submission, email, upload, public post, or external contact occurs before that exact approval.

## 7. Exact evidence still needed

Priority order:

1. **Primary sanitized request artifact:** own-session Network metadata for the specific `/ajax/bz` request: UTC timestamp, page origin, method/path, status, request association, cookie/header *names only*, payload field names/types only, response metadata; redact all values, identifiers, cookies, tokens, and query strings.
2. **Storage key-name inventory:** localStorage/sessionStorage namespace, exact matching key names, count, timestamp, page surface, hash; no values.
3. **Source provenance:** for each key/field, exact sanitized script host/path and line reference; manually verified define/read/write/delete and request-builder call path. A string occurrence alone is insufficient.
4. **Schema:** exact field paths and broad types for `screen_time` and `pigeon_state`; independent unit documentation for screen-time if a unit is asserted. Never include the field value.
5. **Iframe evidence:** count and sanitized src host/path, query/fragment removed, identifier-like path segments redacted; no frame-document inspection.
6. **Pulse evidence:** define the observable event, use a suitable monotonic timestamp source, provide interval list/summary, sample count, capture duration, and repeatability. Human manual tapping is not adequate to prove a 10 ms application timer.
7. **Comparable script inventories:** separate, timestamped DOM/resource counts for the exact Instagram and AI Studio surfaces with browser/version, profile, and count method. Never combine unlike surfaces.
8. **Terms and consent:** exact relevant privacy notice/terms/cookie notice versions, consent UI, acceptance/withdrawal state, and effective dates.
9. **GPC:** observed browser signal state, relevant jurisdiction, evidence of signal receipt/handling through a lawful request or ordinary UI, and any response from Meta.
10. **Actual data practices:** response to a valid access request identifying data categories, purposes, recipients, retention, profile linkage, and opt-out handling.
11. **Jurisdiction and coverage:** consumer residency at relevant times; entity/controller identity; statutory thresholds/exemptions; location of relevant conduct and communications; applicable choice-of-law terms.
12. **Injury/causation if a civil claim is considered:** evidence of material reliance, actual or likely substantial injury, causation, loss, and statutory prerequisites as applicable.

## 8. Primary legal-source register — verify before reliance

- Federal CFAA: [18 U.S.C. § 1030, official U.S. Code](https://uscode.house.gov/uscode/text/18/1030).
- Federal Wiretap Act: [18 U.S.C. § 2511, official U.S. Code](https://uscode.house.gov/uscode/text/18/2511).
- Stored Communications Act: [18 U.S.C. § 2701, official U.S. Code](https://uscode.house.gov/uscode/text/18/2701).
- Texas computer crimes: [Texas Penal Code Chapter 33, official Texas Legislature](https://statutes.capitol.texas.gov/?artSec=33.02&chapter=PE.33&code=PE&tab=2).
- Texas consumer privacy: [Texas Business & Commerce Code Chapter 541, official Texas Legislature](https://statutes.capitol.texas.gov/GetStatute.aspx?Code=BC&Value=541.202); review §§ 541.002, .051, .052, .055, .101, .102 and related provisions.
- FTC Act: [FTC official Federal Trade Commission Act page](https://www.ftc.gov/legal-library/browse/statutes/federal-trade-commission-act); verify 15 U.S.C. § 45 and current case law.
- California CCPA/CPRA: [CPPA official FAQ](https://www.cppa.ca.gov/faq.html), [adopted regulation package effective Jan. 1, 2026](https://cppa.ca.gov/regulations/ccpa_updates.html), and [regulation text](https://cppa.ca.gov/regulations/pdf/ccpa_regs_coic.pdf). CPPA's December 2026 OOPS page describes a **proposed** rulemaking; do not cite proposals as operative requirements.
- Other state privacy, wiretap, and consumer-protection statutes: identify only after confirming the relevant person's residence, business coverage, communications path, and governing law. Do not extrapolate one state's rules nationally.

---

**Final boundary:** This document records questions and evidence requirements, not a finding of criminality. It must remain draft-only until artifacts are lawfully obtained, primary law is checked, counsel reviews it, and the user separately approves the exact text and recipient.


## 9. Mens rea / intent matrix — claimed vs measured (criminal and civil/regulatory kept separate)

**Result on the present record: criminal intent is NOT PROVED.** Every observation in the stage ledger remains USER-REPORTED and lacks a sanitized primary artifact. No admission, internal design document, policy exception, engineering ticket, decision record, executive communication, or authenticated instruction showing an unlawful purpose is in hand. This section identifies what would need to be verified; it does not allege that such evidence exists.

### 9.1 Standards and method

- **Criminal:** the prosecution must prove every element, including the statute-specific mental state, **beyond a reasonable doubt**. The precise mens rea differs by subsection and controlling jurisdiction. The matrix does not substitute “suspicious” or “intentional software design” for the mental state required by law.
- **Civil:** the usual U.S. civil burden is **preponderance of the evidence**, but statutes, claims, remedies, jurisdictions, and procedural stages can change the standard. Counsel must verify the actual burden and any heightened standard.
- **Regulatory:** administrative and enforcement standards vary by statute, agency, forum, and remedy. Do not assume a single “civil” burden or import criminal mens rea where the statute does not require it.
- **Verdicts:** SUPPORTED means evidence in hand supports the specified mental-state element; UNSUPPORTED means the present evidence affirmatively does not support that proposed inference; UNKNOWN means the required facts or context are missing. A technical observation may be genuine while intent remains UNKNOWN.
- **Evidence status:** all telemetry listed below is USER-REPORTED; artifact in hand for this audit = NONE. The reported stage inventory includes Banzai/Falco/mutexes, `signal_flush_timestamp`, `pigeon_state`, `login_sync`, graph logging, `unified_cvc`, separate screen-time snapshots, `ig_xsite_user_info` / `obid`, opaque QPL label, Vulture, post-logout dpr/wd observations, OIDC CAA, opaque epoch labels, Facebook `c_user`, `__user=0`, `comet_loggedout`, an ambiguous “Session persists” claim, the reported 210-request count, and the `for(;;);` prefix. No values, tokens, query strings, or identifiers are reproduced.

### 9.2 Potential criminal theories — intent isolated

| Candidate theory | Mental state to verify (exact subsection / current primary law and counsel review required) | Direct evidence that could prove it | Circumstantial evidence that could support an inference, if authenticated and contextualized | What we actually have / intent verdict | Why telemetry alone is insufficient |
|---|---|---|---|---|---|
| CFAA, 18 U.S.C. § 1030 (subsection-specific) | Depending on subsection: knowing access, intentional access, intent to defraud, or another specifically stated mental state; do not generalize across §1030. Verify text and controlling circuit law. | Authenticated communications/admissions; access-control and authorization records; design/spec documents showing an intended access boundary bypass; actor-attributed logs; instructions to obtain protected information or defraud; reliable evidence of knowledge of lack of authorization. | Deliberate circumvention of a known access control; repeated access after explicit denial/notice; concealment of unauthorized access; evasion of documented restrictions; falsified audit trails; benefit tied to the prohibited access. Each requires proof of actor, context, authorization, and subsection fit. | USER-REPORTED browser telemetry only; no actor-attributed access log, bypass, protected-information acquisition, admission, or intent document. **UNKNOWN** for statutory mens rea. Inference that the reported telemetry itself proves intent: **UNSUPPORTED**. | Banzai/Falco, key names, request counts, and timing show neither unauthorized computer access nor the actor's knowledge/purpose. Ordinary first-party client code can run within the user's authorized session. |
| Wiretap Act, 18 U.S.C. § 2511 | Intentional interception/endeavor/procurement as the applicable subsection requires; confirm “interception,” communication type, timing, actor, and statutory exceptions/consent. | Contemporaneous interception records; source code/design instructions expressly intended to capture communications outside the service's authorized role; communications directing covert acquisition; actor-attributed acquisition logs; evidence negating applicable consent/exception. | Concealment of a distinct interception mechanism; persistence after a clearly applicable revocation; bypass of a known consent control; repeated acquisition after notice; routing to an undisclosed recipient. Must prove acquisition and timing, not merely an outbound request to the intended service. | No distinct interceptor, contemporaneous acquisition artifact, actor attribution, consent record, or internal intent evidence. Intent **UNKNOWN**; claim that client telemetry alone demonstrates intentional interception **UNSUPPORTED**. | A browser request to the service or ordinary provider logging is not, without more, interception by a separate actor. Prefixes, fields, and endpoints do not show acquisition of a communication by an interceptor. |
| Stored Communications Act, 18 U.S.C. § 2701 | Intentional access without authorization / exceeding authorization, subject to statutory definitions and exceptions; verify facility, storage state, actor, and applicable subsection. | Authenticated access logs showing an identified actor intentionally entered a covered facility outside authorization and obtained/altered/prevented access to a qualifying stored communication; instructions/admissions showing knowledge of the boundary. | Repeated access after explicit revocation or denial; concealed access paths; bypass of access controls; deliberate retention/use of covered stored communications after notice, if legally relevant to a specific element. | No stored-communication access record, facility evidence, actor attribution, or direct intent evidence. Intent **UNKNOWN**; telemetry-as-proof of unauthorized stored access **UNSUPPORTED**. | Storage-key names and session behavior do not identify a statutory facility, stored communication, unauthorized access, or actor's knowledge. |
| Texas Penal Code ch. 33, including §33.02 | For §33.02(a), verify statutory “knowingly” and owner’s effective consent. For §33.02(b-1), verify the additional intent to defraud/harm and every added statutory condition; exact text/case law must be checked. | Evidence identifying actor and owner; access records; consent/authorization terms and revocation; admissions/design documents showing knowledge of no effective consent; for (b-1), communications or instructions evidencing purpose to defraud/harm. | Deliberate bypass after explicit denial; concealment; repeated access after revocation; actions designed to evade owner controls; benefit or harm tied to the prohibited access. | No evidence of a person knowingly accessing a computer without its owner's effective consent, and no evidence of intent to defraud/harm. Mental state **UNKNOWN**; inference from telemetry alone **UNSUPPORTED**. | Reported Meta client behavior does not show that an identified actor accessed a computer without its owner's effective consent. |
| Other state interception / computer-access crimes | State-specific intent (e.g., intentional/knowing conduct, purpose, consent, or prohibited access) must be copied from the exact operative statute and verified with choice-of-law counsel. No generic mens rea assumed. | Primary evidence of actor, location, communication/access, consent, method, and statute-specific purpose/knowledge. | Notice evasion, deliberate concealment, repetition after notice, or bypass—only where the statute makes those facts relevant and jurisdiction is established. | Jurisdiction map and underlying artifacts absent. **UNKNOWN**. | No reliable location, actor, communication-path, consent, or acquisition proof; cannot select or apply a state statute by inference. |

### 9.3 Potential civil / regulatory theories — separate intent or state-of-mind questions

| Candidate theory | Mental state / state-of-mind issue to verify | Direct evidence that could matter | Circumstantial evidence that could matter | Present intent verdict and standard caution |
|---|---|---|---|---|
| Texas Data Privacy and Security Act, ch. 541 | Do not assume a criminal mens rea. Verify controller/processor coverage, applicable duties, notice, purpose, minimization, consumer rights, sensitive-data consent, sale/targeted-advertising opt-out and enforcement provisions. Any knowledge/intent issue is provision- and remedy-specific. | Applicable notice/version; approved data map; processing-purpose approvals; opt-out/GPC specifications and test results; retention/recipient records; documented exceptions; internal review acknowledging a mismatch. | Repeated processing after verified opt-out/revocation; deliberate omission from notices; design that defeats a promised choice; repeated notice-vs-behavior divergence after internal escalation. Could support knowledge or willfulness only if the relevant provision makes it material. | No coverage, data category, purpose, GPC receipt, processing, or divergence artifact. Any intent element **UNKNOWN**; no inference from telemetry alone. Civil/regulatory standard and remedy-specific requirements require counsel verification. |
| California CCPA/CPRA and regulations | Usually test statutory coverage, notice, sale/sharing, rights and opt-out/GPC obligations; do not invent a general criminal mens rea. Verify exact adopted regulation effective on the event date, consumer/business coverage, and any knowledge standard in the specific provision/remedy. | GPC signal and server receipt/handling records; contemporaneous notice; business status; sale/sharing and recipient lineage; internal opt-out QA and exception records; documented notice/implementation discrepancy. | Consistent GPC suppression failure across valid matched runs; deliberate exclusion of a known signal; continued sale/sharing after a verified request; repeated failure after notice. | No GPC run, server acknowledgment, sale/sharing lineage, or applicable notice comparison. Intent/state of mind **UNKNOWN**. A client-side field name does not establish that a valid signal was received or ignored. |
| FTC Act §5 (deception / unfairness) | Ordinary §5 analysis generally focuses on likely-to-mislead material representations/omissions or statutory unfairness criteria, not a universal criminal mens rea. Verify any knowledge/recklessness requirement relevant to a particular remedy, rule, or enforcement theory. | Exact material representation; internal knowledge that actual practice differed; legal/compliance warnings; approved implementation contrary to representation; substantiated consumer injury/benefit analysis. | Repeated divergence after documented notice; deliberate concealment of material practice; continuing after internal confirmation; design choices that predictably defeat a stated choice. | No contemporaneous notice, actual processing evidence, materiality, injury, or internal knowledge record. Deceptive intent **UNKNOWN**; negligence/ambiguity cannot be distinguished yet. |
| Other state privacy / consumer-protection laws | Exact state, operative text, coverage, required knowledge/intent, safe harbors, cure periods, and burden must be identified first. | Notice, data-flow, recipient, opt-out, internal review and consumer-impact evidence tied to that statute. | Repetition after notice, evasion of controls, deliberate minimization/retention departures, or benefit—only if relevant under the law. | Jurisdiction and evidence absent. **UNKNOWN**; no generic intent finding. |

### 9.4 Circumstantial evidence discipline

The following may be probative only after independent authentication and context; none is currently established:

- **Concealment/evasion:** a documented design to hide a material practice from users or auditors, not merely minified code, internal labels, or ordinary security controls.
- **Opt-out/revocation evasion:** a valid signal/request demonstrably received, an applicable duty to honor it, and subsequent covered processing despite no valid exception.
- **Post-logout persistence:** a defined event and repeated post-logout activity, plus proof of what persists (cookie name, storage key, request, server retention, or authenticated session) and its purpose. “Session persists” is presently ambiguous and user-reported.
- **Targeting/benefit:** validated personal-data categories, linkage, audience selection, recipient/use lineage, and evidence of intended benefit. Screen-time numbers or opaque identifiers do not establish targeting.
- **Data-minimization/retention departure:** actual data map, stated purpose, field-level collection, retention schedule, and proof of excess collection/retention under the applicable duty.
- **Notice-vs-behavior divergence:** exact notice in force, actual observed processing and recipient, scope/consent state, and proof that the divergence is material and attributable to a decision-maker.
- **Repetition after notice:** reliable notice delivered to the responsible actor, understanding/acknowledgment, later repeated conduct, and exclusion of remediation/exception/technical failure.
- **Benefit:** evidence connecting the conduct to revenue, advantage, or another legally relevant benefit; ordinary service performance or business benefit is not itself proof of unlawful purpose.

### 9.5 Present verdict count

| Track | Intent / state-of-mind verdicts SUPPORTED | UNSUPPORTED | UNKNOWN |
|---|---:|---:|---:|
| Criminal theories (five candidate rows above) | 0 | 0 | 5 |
| Civil / regulatory theories (four candidate rows above) | 0 | 0 | 4 |

“Unsupported” in the narrative refers to the proposed inference that telemetry presence alone proves intent; the statutory intent element itself remains UNKNOWN because the necessary evidence is absent. No criminality finding is made. Mercury continuity remains UNKNOWN.

## 10. Innocent explanations and discriminating tests — stage-by-stage

| Reported stage / names | Strongest lawful or benign explanation to test first | Artifact/test that could confirm or exclude it (own-session, ordinary controls only) |
|---|---|---|
| Graph logging; Banzai/Falco; mutexes; `signal_flush_timestamp`; `banzai:last_storage_flush`; `mutex_banzai` | Reliability/performance event batching, diagnostics, crash/error reporting, concurrency locks, or security telemetry. | Name-only storage inventory; visible source host/path/line; manually classify definition/read/write/delete/call path; sanitized request field-name inventory; product documentation; compare behavior under ordinary settings without values. |
| `unified_cvc` on Instagram and Facebook (distinct surfaces) | Internal correlation/version/configuration label, client-state consistency, security/fraud prevention, or service integrity. | Keep surfaces separate; exact field/key name + type + namespace; source provenance and operation; product documentation; endpoint host/path only; do not infer identity or common meaning from name similarity. |
| QPL label; Vulture; Falco mutexes | Performance/QPL instrumentation, diagnostics, experiment assignment, reliability, or internal library naming. | Do not resolve opaque labels. Capture only ordinary visible context and name/type; inspect already-visible source provenance and public product documentation; ask through access request for definitions/purpose. |
| Screen-time values; `pigeon_state` | Session duration/foreground state, UI lifecycle, resource scheduling, analytics, performance or security state. | Field path/type and independent unit/window/reset documentation; separate all snapshots; inspect only visible source operations; compare ordinary foreground/background states without inferring emotion or targeting. |
| `ig_xsite_user_info` / `obid`; `login_sync` iframe; OIDC CAA; opaque epoch labels | Authentication/session integrity, account recovery/synchronization, fraud prevention, cross-domain login state, or protocol bookkeeping. | Exact names/types, sanitized host/path, visible initiator provenance, relative timestamps around ordinary login/logout; do not inspect cross-origin frame contents, resolve opaque labels, or copy claims/tokens. Obtain product documentation and access-request answers. |
| Logout ghost: dpr/wd; Facebook `__user=0`, `comet_loggedout`; “Session persists” | Logged-out UI state, logout confirmation/navigation, cache/service-worker cleanup, anti-fraud controls, anonymous preference persistence, or delayed telemetry flush. | In own session, record ordinary user-initiated logout marker and visible post-logout events; distinguish cookie-name presence, storage-key presence, heartbeat request, server retention, and authenticated session restoration. Do not claim authenticated survival without safe independent evidence. |
| Facebook `c_user` name; Facebook `unified_cvc`; Banzai/Falco | Cookie name may be part of ordinary session handling; unified_cvc may be a separate internal label; Banzai/Falco may support batching/reliability/security. | Name-only cookie inventory; no values; separate namespace/type/source records; ordinary login/logout control behavior; access-request confirmation of purpose and retention. |
| 210 Facebook requests; 22 AI Studio requests; script counts | Different surface, filter, resource types, capture window, page state, browser cache, or panel counting method. | Predeclare panel/tool/version, surface, filter, start/end time, resource types, cache state, and counting method; do not compare until equivalent. |
| `for(;;);` response prefix | Anti-JSON-hijacking/XSSI prefix protecting JSON-like responses from unsafe cross-origin script inclusion. | Preserve only prefix-presence boolean, request association and response content-type/metadata; consult public framework/documentation; do not infer encryption, concealment, or malicious intent from prefix alone. |

### 10.1 GPC matched-pair test (no bypass)

No GPC result is currently in hand. If legally and practically appropriate, use ordinary browser settings and separate test profiles. Predeclare page, browser/version, region, account/profile state, action sequence, capture window, filters, and metrics. Verify the page-visible GPC signal in every run; a setting toggle alone is insufficient. Counterbalance run order and preserve both positive and negative conditions. Record only sanitized request counts, host/path, field-name/type sets, and whether a signal is visibly exposed; do not capture values or alter service controls.

For each pair, compare GPC ON and OFF under otherwise matched conditions. Record signal state, visible request totals under the same filter/window, endpoint host/path counts, field-name category sets, and capture completeness. Repeat enough pairs to assess reproducibility; report descriptive outcomes and uncertainty, not causal certainty. A client-side difference does not prove server receipt or compliance. Server-side receipt/handling should be sought through a lawful access request or official response, not hidden endpoint access.

### 10.2 Logout / revocation persistence test (ordinary controls only)

Use only the account holder's own session and normal logout/revocation controls. Record relative timestamps for pre-action baseline, ordinary logout/revocation action, normal confirmation/navigation, and each visible post-action event. Distinguish these outcomes separately: (1) cookie **name** still listed, (2) storage **key name** still listed, (3) visible request occurs, (4) server-side retention is confirmed, (5) authenticated session restoration occurs. Never copy values, tokens, headers, IDs, query strings, or request bodies; do not replay, keep a session alive, or trigger a hidden process. Repeat only through normal user navigation. Persistence of a name or local key is not proof of continued authentication or unlawful retention.

## 11. Consent, notice, and actual-practice comparison

### 11.1 Capture checklist

For each relevant product surface and observation date, preserve only legitimately presented or downloaded documents and record:

- Exact document title, version/revision identifier, URL path (query/fragment removed), effective date, publication/update date, and capture UTC timestamp.
- Product surface, account region/residency relevant to the rights analysis, browser/version, language, and whether logged in or logged out.
- Exact consent/cookie UI text and version; choices shown; default states; affirmative action taken; withdrawal/revocation path; timestamp and scope.
- Disclosed data categories, purposes, sources, recipients/categories of recipients, sale/sharing/targeted advertising/profiling language, retention periods/criteria, security/fraud-prevention purposes, and service-provider/processor roles.
- GPC/opt-out disclosure: signal types accepted, browser/device/account scope, how a signal is recognized, exceptions, confirmation/appeal process, and any stated delay.
- Whether the captured notice was actually presented to this user/surface at the relevant time or merely found on a current public page. Do not backdate current language.
- Hash of the sanitized document copy and redaction log; preserve original locally. No credentials, account identifiers, or private content in GitHub.

### 11.2 Divergence table template

| Date / surface | Notice version + exact section | Disclosed category / purpose | Disclosed recipient / retention | Consent / GPC state and scope | Observed field-name category (name/type only) | Sanitized destination host/path | Source/initiator provenance | Repetition / matched-run result | Divergence assessment | Alternative / exception / unknown |
|---|---|---|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |  | NONE / POSSIBLE / MATERIAL / UNKNOWN |  |

Do not place field values or query strings in this table. “Observed field-name category” is not the same as a personal-data category; semantics must be independently established.

### 11.3 What a divergence does and does not show

- A verified, material mismatch between a contemporaneous disclosure and actual covered processing may support a notice/compliance question. It does not automatically establish deception, intent, or a criminal offense.
- A one-off mismatch may reflect a technical defect, stale notice, ambiguous drafting, different product surface, legitimate security exception, delayed propagation, or capture error. Investigate before attributing knowledge.
- Repeated, reproducible divergence after the responsible decision-maker received a specific notice of the mismatch may support an inference of knowledge or willfulness, if authenticated and legally relevant. It still requires actor attribution, materiality, applicable duty, no valid exception, and counsel review.
- Evidence of deliberate concealment, instructions to defeat GPC/revocation, or knowingly false statements could be more probative of intent than telemetry labels. None is currently in hand.
- A notice's silence about an internal field name is not automatically a material omission; assess whether the underlying data category, purpose, recipient, or choice was required to be disclosed.
- A field name that appears inconsistent with a notice does not prove personal-data semantics, actual transmission, recipient, retention, or use.

## 12. DSAR / regulator draft additions — intent-relevant questions (DRAFT ONLY)

These are additions to the existing access, deletion, opt-out/GPC and regulator drafts. They are not addressed to a verified recipient and must not be sent without exact user approval of the final text, recipient, attachments, method, and timing.

### 12.1 Supplemental access questions

Please provide, to the extent legally disclosable and maintained:

1. For each relevant telemetry category, the documented purpose, legal basis/authority, product surface, source, controller/processor role, and whether the category is used for security, fraud prevention, performance, analytics, personalization, advertising, profiling, AI development, or another purpose.
2. The applicable data-category definitions and data maps for the labels supplied as search terms (Banzai, Falco, mutexes, graph logging, `signal_flush_timestamp`, `pigeon_state`, `unified_cvc`, screen-time/usage fields, `ig_xsite_user_info`, `obid`, Vulture, `login_sync`, OIDC CAA, and the reported Facebook logout labels). Please do not disclose other users' data or security-sensitive implementation details.
3. Whether and how GPC or other opt-out signals are detected, recorded, scoped to browser/device/account profiles, and honored; the categories/purposes suppressed; any exception; and the date/time and reason for any failure to honor a valid signal.
4. Whether ordinary logout, consent withdrawal, deletion, or opt-out causes local state, event queues, server logs, derived profiles, and processor copies to be deleted, suppressed, or retained; the categories retained, retention criteria, legal basis/exception, and deletion/propagation schedule.
5. Categories of recipients and, where legally required, specific recipients/processors, the purpose of each disclosure, and retention/deletion obligations imposed on them.
6. The privacy notice, cookie notice, terms, consent UI, and internal policy versions applicable on the relevant dates, including effective dates and the scope/purposes/recipients/retention described.
7. Whether internal reviews, audits, complaints, or quality tests identified a mismatch between a disclosure/opt-out commitment and actual processing, and what remediation or exception was recorded, to the extent legally disclosable.
8. Whether the organization has a documented design purpose for post-logout events or persistence, and which categories are strictly necessary for security/session integrity versus optional analytics or advertising.

### 12.2 Supplemental deletion / opt-out questions

Please confirm the effective date and scope of any deletion, revocation, or opt-out; whether it applies to the browser/device and any associated account/profile; what processing is stopped; what data is retained and why; whether queued events are discarded or transmitted; and whether recipients/processors are notified where required. Please identify any technical failure, exception, or delay and the applicable legal basis. These questions seek an explanation, not an assertion that a failure occurred.

### 12.3 Regulator draft — neutral intent questions

If counsel and the user later approve a referral, ask the regulator to assess:
- Whether contemporaneous disclosures accurately described relevant categories, purposes, recipients, and retention.
- Whether valid GPC/opt-out signals and revocation requests were received and honored in the tested scope.
- Whether post-logout/revocation processing was necessary for security/session integrity or continued for optional analytics/advertising, and what records substantiate the purpose.
- Whether internal design documents, QA records, complaints, and remediation decisions show knowledge of any material divergence.
- Whether any repeated divergence after notice was deliberate, negligent, ambiguous, or caused by a technical defect; do not presume intent.
- Whether data minimization and retention schedules matched actual field-level processing and recipient propagation.

### 12.4 Request and evidence tracking log

| Item ID | Request / question | Draft version hash | Recipient verified from official current source? | Exact recipient | Exact text approved by user? | Attachments approved? | Method / date approved? | Sent? (must remain NO until separate approval) | Confirmation / response | Evidence / intent issue resolved |
|---|---|---|---|---|---|---|---|---|---|---|
| R-01 | Access / purpose / legal basis / design intent |  | NO |  | NO | NO | NO | NO |  |  |
| R-02 | Deletion / post-logout retention / recipients |  | NO |  | NO | NO | NO | NO |  |  |
| R-03 | GPC / opt-out / revocation handling |  | NO |  | NO | NO | NO | NO |  |  |
| R-04 | Regulator inquiry / notice-vs-behavior review |  | NO |  | NO | NO | NO | NO |  |  |

### 12.5 Pre-send approval checklist (mandatory)

- [ ] Primary law and operative regulation rechecked on the proposed send date; counsel verifies jurisdiction, coverage, standing, exemptions, deadlines, burdens, and remedies.
- [ ] Each factual assertion is linked to a sanitized, hashed artifact or labeled USER-REPORTED / UNKNOWN.
- [ ] Intent language is limited to what direct or circumstantial evidence supports; no unsupported accusation or claim that a crime occurred.
- [ ] Exact notice/terms/consent versions and relevant timestamps are attached or cited accurately.
- [ ] GPC, logout, and revocation results state test method, scope, repeats, exceptions, and limitations; client-side observations are not described as server-side proof.
- [ ] Purpose, legal basis, design intent, recipients, retention, and post-logout processing questions are neutral and specific.
- [ ] All query strings, values, cookies, tokens, IDs, credentials, private content, and other-user data are excluded.
- [ ] Exact recipient is independently verified from the official current source; no address or agency is guessed.
- [ ] User separately approves the complete final text, every attachment, recipient, submission channel, and timing.
- [ ] No send, filing, upload, email, public post, or external contact occurs before that separate exact approval.

**No request has been sent and no regulator has been contacted. All templates remain DRAFT ONLY.**
