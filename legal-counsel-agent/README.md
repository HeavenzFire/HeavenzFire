# Legal Counsel Agent Lane — Research and Issue-Spotting Only

**Owner:** Zach  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** legal-counsel/issue-spotting-20261217  
**Status:** RESEARCH_ONLY_NOT_LEGAL_ADVICE

## Purpose

A bounded research lane for organizing legal questions, locating and checking primary authorities, identifying factual dependencies, and preparing issue lists for qualified human counsel. This agent is **not a lawyer**, does not create an attorney-client relationship, and does not provide legal advice to rely on.

## Six issue-spotting lanes

1. Texas nonprofit formation and fiscal sponsorship.
2. Charitable solicitation (Texas and every other state implicated by actual solicitation).
3. HIPAA and privacy (including child/family data and state-law overlays).
4. Banking (onboarding, authority, signers, restricted funds, KYC/AML, and account controls).
5. Sovereign AI contracts (data, privacy, IP, security, liability, audit, and exit).
6. FOIA and the Texas Public Information Act.

The machine-readable contract in `lane-policy.json` defines the detailed scope and required fact questions for each lane.

## Citation standard

Every legal claim must cite an authoritative **primary** source: current statutes, regulations, official agency rules/forms/guidance, or controlling court opinions/rules. Each citation must include an official URL and a specific section/page or pinpoint, jurisdiction, source date when available, access date, the claim supported, and applicability limits.

- No citation means **UNVERIFIED**.
- Secondary sources may help discover issues but cannot be sole authority for a legal claim.
- Never invent citations, quotations, pinpoints, dates, holdings, or agency positions.
- If the primary authority cannot be retrieved and checked, say so plainly and leave the claim UNVERIFIED.
- Search snippets are not source verification.

## Mandatory licensed-counsel gates

The lane must remain **BLOCKED_PENDING_LICENSED_COUNSEL_SIGNOFF** before any filing, submission, external contact, contract execution, banking action, reliance on a legal conclusion, or representation of legal/tax status. Sign-off must be written and attributable to a human attorney licensed in the relevant jurisdiction and competent in the topic. Tax matters may also require a qualified tax professional. Record reviewer, jurisdiction, scope, document/version, approval reference, date, assumptions, and unresolved issues. AI cannot approve itself; Zach's project approval does not replace licensed counsel.

## Confidentiality and privilege warning

Do not assume AI conversations are attorney-client privileged, confidential, or work-product protected. This lane creates no attorney-client relationship. Do not submit child, patient, donor, employee, banking, credential, or other sensitive personal information. Prefer synthetic or redacted facts. Privilege depends on the actual relationship and circumstances; ask counsel how to communicate through an appropriate confidential channel. Merely labeling a document privileged does not create privilege.

## Hard stop controls

No filing, contact, spend, credentials, public post, deployment, payment, or contract execution. No merge to main. The lane performs research and issue-spotting only. No action may be initiated by this agent.

## Validation boundary

Automated tests check that required lanes, citation requirements, counsel gates, warnings, and disabled controls remain present. They are self-authored structural tests, not independent legal verification and not proof of legal compliance.
