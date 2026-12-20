# Client Onboarding & Privacy Acceptance Gates

**Status:** Operational design; not legal advice, a compliance certification, or proof that controls are implemented.  
**Prepared:** 2026-12-20  
**Owner attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Initial commercial context:** Proposed $250 assessment credited toward a separately approved $1,500–$2,500 pilot. No client engagement, authorization, signed agreement, or production access is implied by this document.

## 1. Purpose and non-negotiable rules

This procedure governs qualification, onboarding, data classification, access, pilot readiness, incident handling, and offboarding.

1. No client data is accepted before the client, authority, purpose, scope, data category, processing environment, and applicable contract terms are documented.
2. Use synthetic data by default. Production data is a separate, gated exception.
3. Do not request passwords, MFA codes, recovery codes, API keys, private keys, or shared administrator credentials.
4. Do not access a client system unless the client has authorized the named person, system, purpose, permission level, and time window in writing.
5. No client information is used for advertising, sale, unrelated analytics, cross-client enrichment, model training, or unrelated product development.
6. No external AI, hosting, analytics, support, or subprocessors receive client data unless the client has approved the specific provider and transfer in writing and the required legal/security terms are in place.
7. If legal applicability, authority, controls, or incident obligations are unknown, pause. If a requirement cannot be met, refuse the data or service.
8. Never claim HIPAA, GLBA, FTC Safeguards Rule, IRS, SOC 2, ISO 27001, or other compliance/certification without a documented basis and qualified review.

## 2. Ternary decision record

Every gate receives one state and an evidence reference.

- **+1 VERIFIED:** Current evidence supports the exact condition being assessed.
- **0 UNKNOWN:** Evidence is absent, stale, incomplete, contradictory, or outside the reviewer’s competence. Pause the affected activity.
- **-1 BLOCKED / DISPROVEN:** Authorization is absent or denied, a control fails, the proposed use is prohibited, or the risk is unacceptable. Do not proceed.

A design document, checkbox, self-authored test, verbal assurance, or unsigned draft is not implementation evidence. A gate may be +1 for document existence while the corresponding operational control remains 0.

## 3. Onboarding sequence

### Gate A — Business and authority
- Record the contracting party’s exact legal name, jurisdiction, business address, and authorized signatory.
- Verify the signatory’s authority through an appropriate business record or written client attestation plus counsel-approved verification.
- Identify the client’s role: controller/business, covered entity, business associate, tax preparer, financial institution, or other role as applicable. Do not infer legal status from a business label alone.
- Identify the actual service recipient and whose instructions govern the processing.

### Gate B — Scope and purpose
- Write a statement of work (SOW) with included tasks, excluded tasks, deliverables, acceptance criteria, milestones, dependencies, and named client approver.
- Identify whether the service only analyzes synthetic/public data, handles internal business data, or processes regulated/customer information.
- Define the specific permitted purpose. Any new purpose, data type, system, user, provider, or integration requires written change approval.
- Do not provide tax, legal, accounting, medical, or other licensed professional advice unless appropriately authorized and qualified.

### Gate C — Data inventory and classification
For each data set, record:
- Data owner/controller and source.
- Categories and examples of fields.
- Whether it includes personal data, sensitive data, taxpayer information, credentials, financial account data, PHI/ePHI, or other regulated data.
- Data subjects and approximate record volume, if known.
- Collection authority and permitted purpose.
- Location, transfer path, retention period, and deletion/return instructions.
- Required legal, contractual, and client approvals.

Classify at least as: Public; Internal; Confidential; Restricted/highly sensitive; or Regulated. Classification is an operational label, not a legal conclusion.

### Gate D — Regulatory and contract assessment
- Determine with qualified counsel/compliance support whether HIPAA, GLBA/FTC Safeguards Rule, tax-preparer confidentiality and security obligations, Texas privacy law, state breach laws, contractual duties, or other rules apply.
- Determine whether HeavenzFire is acting as a service provider, data processor, business associate, subcontractor, or independent recipient for the actual processing.
- Complete an MSA and SOW. Add a data processing/security addendum (DPA) where appropriate. Execute a BAA before any PHI is created, received, maintained, or transmitted on behalf of a covered entity/business associate when the relationship requires one.
- Confirm downstream provider agreements before data is sent to a subprocessor.

### Gate E — Environment and access
- Create a client-specific workspace and separate identity/permissions boundary.
- Use individual accounts, MFA where available, least privilege, time-bounded access, and documented revocation.
- Keep secrets in an approved secret store; never put secrets in source, prompts, tickets, screenshots, or logs.
- Confirm encryption, backup, restore, logging, network egress, software update, and incident procedures against the actual environment.
- Record test evidence, date, tester, scope, outcome, and exceptions.
- Do not treat “offline-first” as proof of isolation. Verify network egress and provider behavior.

### Gate F — Pilot release
- Use synthetic data first.
- Validate input/output correctness, failure handling, access boundaries, data leakage controls, export controls, and recovery.
- Record measured baseline and results, with units, sample size, method, and limitations.
- Obtain written client approval of the specific production data, users, systems, and workflow before any production transition.
- Stop if any gate is 0 or -1 for a required condition.

### Gate G — Closure and offboarding
- Deliver only agreed outputs through an approved channel.
- Revoke temporary access and confirm credentials/tokens issued for the work are disabled or rotated by their owner.
- Return or securely dispose of client data according to the signed agreement and applicable law; document completion and exceptions.
- Preserve only records required by law, contract, or legitimate security/audit needs, with restricted access and defined retention.
- Confirm subprocessor disposition where relevant and provide a closure record.

## 4. Data acceptance matrix

| Data class | Default pilot posture | Minimum gate |
|---|---|---|
| Public | May be used within scope | Source and permitted use recorded |
| Internal business documents | Restricted workspace | Written scope, client authorization, access controls |
| Confidential contracts/financial reports | Minimize and isolate | DPA/security terms as applicable, encryption, access log |
| Taxpayer/customer information, TINs, SSNs, bank details | Do not ingest for initial demo | Written authority, applicable legal review, approved environment, heightened controls |
| Credentials, MFA/recovery codes, private keys | Do not collect | Use delegated/temporary scoped access instead |
| PHI/ePHI | Refuse or pause by default | Legal role determination, required BAA chain, approved environment, documented safeguards and incident obligations |
| Children’s or other sensitive personal data | Do not ingest by default | Counsel review, lawful basis/consent where required, heightened controls |

“De-identified” is not a magic label. Require a documented method and assess re-identification risk. Prefer synthetic records that were never derived from identifiable client records.

## 5. PHI / HIPAA stop-work gate

Do not accept PHI/ePHI until a qualified reviewer has determined the parties’ roles and the applicable HIPAA requirements. A CPA firm is not automatically a covered entity or business associate merely because it is a CPA firm; a CPA or vendor may, however, become a business associate or subcontractor when its actual service involves PHI on behalf of a covered entity or business associate.

Before PHI processing, verify:
- The covered entity/business associate relationship and the precise service purpose.
- Whether a BAA is required and, if so, that it is executed before PHI handling.
- Any required downstream BAA(s) with providers that create, receive, maintain, or transmit PHI on the business associate’s behalf.
- Permitted uses/disclosures, minimum necessary where applicable, safeguards, incident reporting, cooperation, termination, and return/destruction provisions.
- A documented security risk analysis/risk management process and tested controls appropriate to the system.
- Whether each cloud, model, storage, backup, support, logging, or monitoring provider can contractually support the required PHI handling.

If PHI arrives unexpectedly:
1. Stop processing and prevent further access or transfer.
2. Do not inspect, copy, transform, train on, or forward the information.
3. Preserve the minimum evidence needed to establish what arrived and when, without spreading the content.
4. Secure/quarantine it using an approved procedure; do not unilaterally destroy evidence or make a legal breach determination.
5. Notify the designated client contact promptly under the contract and escalate to qualified counsel/security personnel.
6. Follow documented client/counsel instructions for return, secure deletion, or preservation.

If the required agreement, safeguards, provider terms, or legal determination cannot be completed, refuse PHI processing.

## 6. CPA / taxpayer information controls

- Treat taxpayer information as highly restricted even when the pilot is not itself a tax-preparation service.
- Start with synthetic records; do not ask for a real return, SSN, TIN, bank record, tax transcript, PTIN, EFIN, CAF number, or client list for a demonstration.
- The client firm remains responsible for its own WISP, legal duties, client notices, and tax-practice obligations. HeavenzFire must not imply that its service replaces the firm's WISP or compliance program.
- Before acting as a service provider, agree on permitted access, safeguards, oversight, incident notice, return/deletion, and any required subcontractor conditions.
- Use MFA for accounts accessing taxpayer information where required/available; do not accept a client’s MFA code.
- Do not use client tax data for model training, advertising, unrelated analytics, or any secondary purpose.
- Do not transmit taxpayer information to public AI tools or unapproved third parties.
- If a suspected incident involves taxpayer information, notify the client immediately under the contract so the firm can activate its incident plan and determine its IRS, FTC, state, law-enforcement, and customer notification duties. HeavenzFire does not independently contact authorities or affected taxpayers unless expressly authorized or legally required.

## 7. Zero-telemetry and online/offline boundaries

“Zero-telemetry” is a design objective, not a blanket assertion that no records exist. The operating policy is:
- No ad trackers, sale/sharing, behavioral analytics, vendor-controlled product telemetry, model training, or undisclosed phone-home traffic involving client data.
- Minimal security/audit records may be retained when necessary for access accountability, incident response, contractual duties, or law. They must avoid payloads/secrets, have restricted access and a documented retention period, and be disclosed in the DPA/security schedule.
- Offline mode is the default for sensitive processing where feasible.
- Any online route must name the provider, data fields, purpose, region/location if known, retention, training/use terms, security terms, subprocessors, and transfer mechanism where applicable.
- Block unapproved outbound network access. Test it; do not infer it from configuration intent.
- A provider’s “no training” statement does not by itself establish a compliant data-processing relationship.

## 8. Access, backup, and recovery controls

| Control | Required evidence before production |
|---|---|
| Identity and authorization | Named user, system, purpose, approval, expiry |
| Least privilege | Permission review and negative-access test |
| MFA | Configuration evidence for eligible accounts |
| Encryption | Configuration and restore/transport test; document exceptions |
| Network egress | Observed test and approved destination list |
| Secrets | Secret-store configuration; repository/log scan |
| Backup | Scope, encryption, isolation, access control, retention |
| Restore | Dated restore test and integrity result |
| Logging | Event coverage, no sensitive payloads, retention/access policy |
| Updates | Patch responsibility and current inventory |
| Subprocessors | Named list, approved purposes, contract and flow-down review |
| Incident response | Named contacts, escalation timing, evidence preservation procedure |

Do not advertise a specific RTO/RPO, “unrecoverable deletion,” encryption strength, isolation level, or security certification until independently evidenced. HIPAA encryption implementation specifications are addressable under the Security Rule; document the risk assessment and rationale rather than incorrectly describing every encryption control as an absolute standalone mandate. Contractual policy may nevertheless require encryption as a condition of service.

## 9. Incident response

1. **Detect and record:** Capture time, system, reporter, observed symptoms, and known scope. Avoid copying sensitive payloads into tickets.
2. **Contain:** Disable affected access or isolate affected systems where safe; do not destroy evidence.
3. **Preserve:** Retain relevant logs, images, and system state with chain-of-custody notes where appropriate.
4. **Assess:** Determine affected data categories, individuals, systems, recipients, duration, and whether information was acquired or merely exposed.
5. **Notify:** Escalate to the client’s named incident contact immediately under the contract; counsel/security determine applicable statutory and contractual deadlines.
6. **Remediate:** Close the access path, rotate affected secrets through their owner, patch, and validate.
7. **Recover:** Restore only from verified backups after containment and integrity checks.
8. **Close:** Document findings, decisions, notification ownership, corrective actions, and residual risks.

Never promise a universal notification deadline. HIPAA, FTC, state, contract, and other rules have different triggers, recipients, and timelines. The client and counsel determine legal reporting; HeavenzFire's contract should impose a short operational notice window that leaves time for the responsible party to meet legal deadlines.

## 10. Commercial intake — proposed assessment and pilot

- Assessment price: **$250**, subject to an executed SOW and agreed scope.
- Pilot range: **$1,500–$2,500**, not a fixed quote until scope, deliverables, effort, and acceptance criteria are agreed.
- Credit: the $250 assessment is credited once toward the pilot only under the final signed commercial terms. Credit expiry, refundability, taxes, payment timing, and cancellation terms remain open fields for counsel/business approval.
- No automatic conversion from assessment to pilot.
- No client access, production data, or recurring service without a separately approved scope and authorization.

## 11. Evidence register

For each gate, record: gate ID; status (+1/0/-1); evidence artifact/reference; reviewer; review date; scope; result; exception; expiry/retest date. Keep evidence minimal and do not store client payloads or secrets in this register.

## 12. Primary references (reviewed 2026-12-20)

- HHS, Privacy Rule: Business Associates: https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/business-associates/index.html
- HHS, Summary of the HIPAA Security Rule: https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html
- FTC, Safeguards Rule: What Your Business Needs to Know: https://www.ftc.gov/business-guidance/resources/ftc-safeguards-rule-what-your-business-needs-know
- Texas Attorney General, Texas Data Privacy and Security Act: https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-privacy-rights/texas-data-privacy-and-security-act
- IRS, Publication 4557, Safeguarding Taxpayer Data (current IRS listing showed May 2024 revision on review date): https://www.irs.gov/pub/irs-pdf/p4557.pdf
- IRS, Data breach and tax professionals: https://www.irs.gov/tax-professionals/data-breach-and-tax-professionals
- IRS, 2026 WISP reminder for tax professionals: https://www.irs.gov/newsroom/irs-security-summit-remind-tax-pros-they-need-a-written-information-security-plan-to-protect-client-data

**Limitations:** This document is an internal operating specification. It is not an executed agreement, legal opinion, HIPAA risk analysis, WISP, penetration test, security audit, or compliance certification. Counsel must verify current law, party roles, and the actual technical environment before production use.
