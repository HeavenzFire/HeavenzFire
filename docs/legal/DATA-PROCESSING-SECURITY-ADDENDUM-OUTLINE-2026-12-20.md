# Data Processing & Security Addendum — Attorney Review Outline

**Status:** Contract schedule outline only; not a signed DPA, BAA, legal opinion, risk analysis, or compliance certification.  
**Prepared:** 2026-12-20  
**Applies only when attached to a signed MSA/SOW:** [IDENTIFY AGREEMENT AND PARTIES]

## 1. Parties, roles, and scope
- Customer/controller/business: **[LEGAL NAME AND ROLE — COUNSEL TO DETERMINE]**.
- Provider/processor/service provider: **[LEGAL NAME AND ROLE — COUNSEL TO DETERMINE]**.
- Effective date and incorporated SOW: **[COMPLETE]**.
- This addendum applies only to the personal data and processing activities described in its schedules.
- Do not assume that labels such as “processor,” “service provider,” “business associate,” or “covered entity” apply without analyzing the actual facts and law.

## 2. Processing schedule
Complete before processing:
- Subject matter and duration: **[ ]**
- Nature and purpose: **[ ]**
- Processing operations: **[ ]**
- Data subject categories: **[ ]**
- Personal data categories and sensitive data: **[ ]**
- Special categories/PHI/taxpayer information: **[NONE BY DEFAULT; IF ANY, IDENTIFY AND LEGALLY REVIEW]**
- Processing locations and transfer destinations: **[ ]**
- Customer instructions and authorized users: **[ ]**
- Retention and return/deletion instructions: **[ ]**
- Approved subprocessors: **[NONE UNTIL LISTED AND APPROVED]**

## 3. Documented instructions and purpose limitation
Provider will process covered data only:
- On documented customer instructions and for the identified SOW purpose.
- For the minimum fields and duration reasonably required for that purpose.
- In the approved environment and through approved systems/providers.
- As otherwise required by applicable law, with notice to customer where legally permitted.

Provider will not:
- Sell, rent, share for targeted advertising, or monetize covered customer data.
- Use covered data for model training, generalized model improvement, unrelated analytics, profiling, or cross-client enrichment.
- Re-identify de-identified data or combine it with other data to identify individuals.
- Retain, disclose, or use data for a new purpose without written authorization and legal review.
- Permit unapproved staff, tools, integrations, subprocessors, or external AI systems to access data.

## 4. Confidentiality and personnel
- Access is limited to individually identified personnel with a documented need to know.
- Personnel are bound by confidentiality obligations and receive appropriate training.
- Shared accounts and shared administrator credentials are prohibited.
- Access is reviewed periodically and revoked promptly when no longer needed.
- Provider records the authorization, role, scope, and expiry of access.
- Personnel must not place client data or secrets in source control, general-purpose issue trackers, public AI prompts, screenshots, or ordinary logs.

## 5. Security schedule — controls and evidence
The parties should select controls based on data sensitivity, risk, contract, and applicable law. Each control must be marked **Implemented + evidence**, **Not implemented**, or **Not applicable + rationale**. A policy statement alone is not evidence.

| Domain | Minimum design expectation | Evidence to retain |
|---|---|---|
| Governance | Named security owner, asset/data inventory, risk review | Dated owner and risk register |
| Identity | Unique accounts, least privilege, prompt revocation | Access list and review record |
| Authentication | MFA for privileged/remote access where supported and required | Configuration evidence |
| Secrets | Approved secret manager; rotation and revocation process | Configuration and scan results |
| Encryption | Encryption in transit and at rest as a contractual baseline, with documented exceptions | Configuration and test evidence |
| Network | Segmented client workspaces; deny-by-default egress where feasible | Rules and observed egress test |
| Endpoint | Supported OS, patching, malware protection appropriate to environment | Inventory and update evidence |
| Application | Input validation, dependency review, secure configuration | Test and review records |
| Logging | Security-relevant events, minimal fields, restricted access, retention | Sample redacted events and policy |
| Backup | Encrypted, isolated, access-restricted backups | Backup configuration |
| Recovery | Restore and integrity tests | Dated restore result |
| Incident response | Defined detection, containment, preservation, escalation | Procedure and exercise record |
| Disposal | Approved return/deletion process, including eligible backups | Completion attestation |
| Subprocessors | Due diligence, written approval where required, contractual flow-down | Provider register and agreements |

Encryption is a strong contractual baseline for this service, not a claim that HIPAA makes every encryption specification an absolute requirement in every circumstance. The HIPAA Security Rule labels encryption implementation specifications as addressable; regulated entities must assess and document reasonable and appropriate implementation or alternatives under the applicable rule.

## 6. Online services and subprocessors
No external provider receives covered data until the customer has approved the provider and the required terms are executed.

For each provider, disclose:
- Legal provider name and service.
- Data categories and fields transferred.
- Purpose and processing location(s), if known.
- Retention/deletion policy and backup handling.
- Whether provider personnel can access data.
- Whether data is used for training, product improvement, analytics, or other purposes.
- Security and incident terms.
- Further subprocessors and change notice.
- Applicable transfer safeguards and contractual mechanism, if required.

If an online AI/model provider cannot meet the required confidentiality, data-use, retention, security, and regulated-data terms, do not send the data. Offline processing does not remove the need for endpoint, access, backup, and physical security controls.

## 7. Customer assistance and rights requests
To the extent required by applicable law and the parties’ roles, Provider will reasonably assist Customer with:
- Data subject requests (access, correction, deletion, portability, objection/opt-out).
- Security of processing and risk assessments.
- Regulator inquiries and required records.
- Demonstrating compliance with the obligations in this addendum.

The parties must define request routing, identity verification, response timelines, cost allocation, and limits. Provider must not independently answer a data subject or regulator as Customer unless authorized or legally required.

## 8. Security incidents and breaches
- Provider will notify Customer’s designated incident contact **[SHORT CONTRACTUAL WINDOW TO BE SET BY COUNSEL]** after becoming aware of a suspected or confirmed incident affecting covered data.
- Notice includes known facts, affected systems/data categories, approximate timing, containment steps, and a contact for updates; unknown facts are marked unknown and updated as investigation proceeds.
- Provider preserves relevant evidence, contains the incident, cooperates with reasonable investigation/remediation, and does not make unsupported statements about scope or attribution.
- Customer/counsel determines applicable external notices and regulatory reporting unless Provider has an independent legal duty.
- For PHI/ePHI, a separate BAA must set the HIPAA-required incident and breach provisions and any subcontractor flow-down.
- No clause may delay a notice required by law.

## 9. Retention, return, deletion, and legal hold
At end of service or on valid instruction:
- Return covered data in an agreed export format, or securely delete it, as specified in the SOW and permitted by law.
- Identify backup copies, archives, logs, and provider copies; define their retention and expiry separately.
- Restrict any retained copy to the legal/security retention purpose and keep it protected.
- Do not promise immediate erasure from immutable backups unless the actual system supports and tests it.
- Provide a disposition attestation describing scope, method, date, and exceptions.
- If law, litigation hold, or incident preservation requires retention, notify Customer where legally permitted and isolate the retained copy.
- For PHI, include the BAA-specific return/destruction and infeasibility provisions required by HIPAA.

## 10. Audit and assurance
- Provider will make available reasonable, relevant evidence of the controls applicable to the service, subject to security and confidentiality limits.
- Evidence may include policies, redacted test results, access reviews, backup restore records, incident exercise records, and independent reports if actually held.
- Do not claim an audit, certification, penetration test, SOC report, ISO certification, or independent attestation unless a current report exists and its scope covers the service.
- Customer audit rights, notice, frequency, costs, and remediation timelines: **[COUNSEL TO DRAFT]**.

## 11. Texas privacy and other legal terms
- Counsel must assess the Texas Data Privacy and Security Act (TDPSA), including controller/processor obligations, data processing contract requirements, consumer rights, sensitive data, assessment duties, exemptions, and the small-business exception.
- Do not rely on the TDPSA small-business exception without verifying the federal SBA definition and the provider/customer roles; the Texas AG describes a general small-business exemption with an exception involving sale of sensitive data.
- Counsel must separately assess GLBA/FTC Safeguards Rule, tax-preparer obligations, state breach laws, HIPAA, and other laws based on the parties’ actual activities and data.
- This addendum does not create an exemption from any non-waivable legal obligation.

## 12. PHI / BAA boundary
This DPA is not a BAA and does not authorize PHI processing. If the actual relationship requires a BAA:
- Execute the BAA before PHI is received, created, maintained, or transmitted on behalf of the covered entity/business associate.
- Confirm each provider/subcontractor that handles PHI can meet the required contractual chain.
- Define permitted uses/disclosures, safeguards, reporting, cooperation, access/amendment/accounting support as applicable, subcontractor flow-down, termination, and return/destruction.
- Complete a risk analysis and verify actual system safeguards.
- If these conditions cannot be satisfied, do not process PHI.

## 13. Schedule of unresolved selections
1. Party legal identities and controller/processor/business-associate roles.
2. Exact data categories, subjects, volume, purpose, and processing duration.
3. Approved locations, systems, subprocessors, and AI providers.
4. Security controls actually implemented and evidence.
5. Contractual incident-notice window.
6. Retention, backup expiry, return/deletion, and legal-hold rules.
7. Audit evidence and audit rights.
8. Whether a BAA or additional state/federal addendum is required.
9. Liability, indemnity, insurance, and cost allocation.
10. Governing law and dispute provisions.

## 14. Primary references (reviewed 2026-12-20)
- HHS, Privacy Rule: Business Associates: https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/business-associates/index.html
- HHS, Summary of the HIPAA Security Rule: https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html
- HHS, Sample BAA Provisions: https://www.hhs.gov/hipaa/for-professionals/covered-entities/sample-business-associate-agreement-provisions/index.html
- FTC, Safeguards Rule guidance: https://www.ftc.gov/business-guidance/resources/ftc-safeguards-rule-what-your-business-needs-know
- Texas Attorney General, TDPSA: https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-privacy-rights/texas-data-privacy-and-security-act
- IRS, Publication 4557: https://www.irs.gov/pub/irs-pdf/p4557.pdf
- IRS, Data breach and tax professionals: https://www.irs.gov/tax-professionals/data-breach-and-tax-professionals

**Release condition:** This addendum must be reviewed by counsel, completed with actual party/data/provider details, and executed with the MSA/SOW before covered production data is processed. A separate BAA is required where the relationship and law require it.
