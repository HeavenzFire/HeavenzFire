# Q20 — Legal & Compliance Research Pack

**Status:** Research baseline; not a legal opinion, compliance certification, or filing instruction.  
**Research date:** 2026-12-14  
**Owner:** Human-designated legal/compliance owner (TBD)  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** fractal/q20-legal-compliance-20261214

## Purpose

Provide a traceable, privacy-preserving planning pack for a possible pediatric charitable foundation operating from Texas and potentially serving a national population. No entity has been formed, no license has been verified, no tax exemption has been granted, and no legal determination is made by this repository.

## Decision gates

1. Define the actual activities before selecting an entity: grants only; fundraising; direct services; clinical care; childcare; research; online services; or a combination.
2. Select an organizational path with qualified counsel and tax professionals: independent Texas nonprofit, fiscal sponsorship, partnership with an existing charity, or a foundation structure.
3. Approve governing documents, board composition, conflict controls, financial controls, safeguarding, privacy, records retention, and insurance.
4. Determine each state registration and license from actual activity, location, solicitation footprint, and service delivery.
5. Obtain written counsel review before collecting child/family data, accepting restricted gifts, soliciting across state lines, providing services, or representing tax deductibility.
6. Maintain a dated evidence record for every requirement; unknown is not compliant.

## Key Texas / federal research findings

- Texas nonprofit formation is a Secretary of State filing; the SOS Form 202 instructions list a $25 formation fee and explain registered-agent consent, public filing records, and the need for a Texas registered agent/office. Filing as a nonprofit does **not** itself grant federal tax exemption. See [Texas SOS Form 202 instructions](https://www.sos.texas.gov/business/form-202-instructions) and [Texas OAG registration and filings](https://www.texasattorneygeneral.gov/divisions/charitable-trusts/registration-and-filings).
- Texas OAG says most charities/nonprofits are not required to register with the state; specific categories (including certain law-enforcement telephone solicitations, public-safety organizations, and veterans organizations) have separate registration rules. Do not infer a blanket Texas charitable-solicitation registration requirement. Re-check applicability for the actual model and each state of solicitation.
- Federal 501(c)(3) recognition generally requires Form 1023 or, if eligible, Form 1023-EZ through Pay.gov. Form 1023-EZ eligibility must be checked against the current worksheet; do not assume eligibility.
- Tax-exempt organizations generally have an annual IRS filing obligation; the return type depends on the organization. Failure to file required annual returns/notices for three consecutive years results in automatic revocation.
- A pediatric mission alone does not make an organization a HIPAA covered entity. HIPAA applies to covered entities and business associates as defined by the rule. A written business associate agreement is required when a covered entity engages a business associate for covered functions involving PHI.
- COPPA coverage must be assessed based on operator/activity and FTC Act status. FTC guidance says many nonprofits are outside COPPA because they are not subject to FTC Act Section 5, but this is not a safe blanket exemption for every nonprofit or affiliated commercial operation. Design child-facing systems to minimize data and require parent/guardian workflows unless counsel confirms a different rule.
- National expansion creates a state-by-state review: fundraising/charitable registration, foreign qualification, professional/healthcare licensing, child-protection reporting, privacy, employment, and sales/use-tax questions may vary by state.

## Folder map

- `registers/requirements.json` — legal / governance requirements with applicability gates.
- `registers/licenses.json` — activity-triggered licenses and permits to investigate.
- `registers/privacy-controls.json` — child/family privacy control register.
- `research/organizational-options.md` — Texas and national structural options.
- `research/source-register.md` — primary-source citations and review dates.
- `evidence/README.md` — evidence naming, status and approval protocol.
- `tests/test_registers.py` — offline structural checks.

## Status vocabulary

- `RESEARCH_REQUIRED`: applicability or current requirement not yet confirmed.
- `COUNSEL_REVIEW`: written attorney review required.
- `OWNER_ACTION`: human owner must complete an action.
- `EVIDENCE_PENDING`: action reportedly completed but documentary proof absent.
- `VERIFIED`: dated evidence reviewed by the named human reviewer; not a guarantee of continuing compliance.
- `NOT_APPLICABLE_REVIEWED`: written basis and reviewer recorded.
- `BLOCKED`: do not proceed.

Never mark a requirement VERIFIED based solely on this research pack or an AI-generated summary.
