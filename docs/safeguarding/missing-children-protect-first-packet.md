# Missing-children protect-first packet
## Public-evidence, safeguarding, and referral framework — draft only

**Prepared by:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Status:** Internal draft. Not sent. No agency, family, child, or organization contacted.  
**Data boundary:** Public-source aggregates and provenance only. No child-level registry, identity collection, location disclosure, or case investigation.

> **Protect the child first. Protect the family. Preserve evidence. Do not create a second exposure.**

This packet proposes a cautious support and oversight framework. It is not an emergency response service, law-enforcement body, child-protection agency, investigative newsroom, tip line, or substitute for official missing-child procedures.

---

## 1. Immediate safety rule

If a child may be in immediate danger, contact local emergency services (911 in the United States) or the responsible law-enforcement agency now. Do not wait for this project, a repository update, a public post, or a data analysis.

For a U.S. missing-child report, follow the current instructions of the investigating law-enforcement agency and the National Center for Missing & Exploited Children (NCMEC): https://www.missingkids.org/gethelpnow

Do not independently confront a suspected person, follow a vehicle, enter a property, arrange a meeting, conduct a rescue, or publish a possible sighting. Preserve what was lawfully observed and pass it to the official channel. Do not forward child sexual-abuse material or upload it to this repository.

## 2. Purpose

Improve the quality, safety, and accountability of public-source research concerning children in government custody or care, sponsor placement, release, court-notice service, address quality, runaway reports, and official follow-up.

The work should:
- Keep children and families safer, not make them easier to identify.
- Distinguish administrative failures from confirmed missing-child determinations.
- Preserve source provenance and uncertainty.
- Identify system-level oversight gaps without publishing operational vulnerabilities that could expose a child.
- Route actionable case information to authorized officials rather than collecting it centrally.

## 3. Evidence categories — never collapse them

These are distinct units, cohorts, and events. They must not be added into a single "missing children" number:

- Custody transfer or release.
- Sponsor placement or sponsor follow-up.
- Unserved Notice to Appear or missed court appearance.
- Blank, incomplete, or undeliverable release address.
- Reported runaway from care.
- Agency unable to confirm a child's location at a particular time.
- No subsequent government contact identified.
- Confirmed missing-child report under the responsible agency's definition.
- Child located, contact re-established, and welfare independently assessed.

A child may appear in multiple administrative categories. A no-contact record is not proof of a missing-child report; a missed hearing is not proof of disappearance; an address defect is not proof of trafficking; a location attempt is not a welfare check. Never add unlike figures or subtract cohorts with different dates, units, eligibility, and deduplication rules.

## 4. Protect-first handling protocol

**No case-level intake in this project.** If someone sends private child or family information:
1. Do not copy it into GitHub, chat summaries, issue trackers, logs, analytics, or public documents.
2. Do not investigate, validate, enrich, geolocate, or redistribute it.
3. Direct the sender to the responsible law-enforcement agency/NCMEC using official current guidance. If immediate danger, 911.
4. Preserve only the minimum non-identifying administrative fact needed to document that an unsafe submission route exists; do not retain the underlying personal information.
5. Escalate any suspected exposure or unauthorized access through the responsible organization's approved incident process. This project currently has no operational case-intake or incident-response service.

Never request or store:
- Child names, photos, DOBs, school, precise location, travel route, phone, email, social handles, biometrics, A-numbers, immigration/court case numbers, sponsor identity, caregiver identity, or re-identification keys.
- Private medical, trauma, abuse, exploitation, immigration, or family-court records.
- Unverified allegations about a named person or family.

No public map pins, route predictions, face matching, identity resolution, scraping of private accounts, or automated risk scores.

## 5. Public-source research standard

For each aggregate claim, preserve:
- Issuing agency and exact report/dataset title.
- Publication date, observation period, cohort definition, unit, and cutoff.
- Direct primary-source URL and retrieval date.
- Exact table/page/row where the number appears.
- Whether the number is an agency finding, agency response, secondary tabulation, user-supplied lead, or unresolved claim.
- Whether source bytes were captured and content-hashed; metadata hashes must never be described as source-content hashes.
- Known overlap, missingness, denominator, deduplication method, and caveats.

Status vocabulary:
- **Verified primary:** exact claim and scope supported by a primary source.
- **Verified approximate / official response:** source supports an approximate or agency-reported aggregate with stated limitations.
- **Secondary / pending primary recheck:** secondary presentation needs reconciliation to original data.
- **Unverified lead:** no reproducible primary source or denominator yet.
- **Unknown:** not established.
- **Contradicted:** primary evidence conflicts with the claim.

A hash of source metadata proves only that the recorded metadata has not changed relative to the hash input; it does not prove the underlying report or dataset is unchanged. Keep source-content hashes null until original bytes are captured.

## 6. Current ledger boundaries

The existing repository ledger states that it contains public-source research and no private child/family case-level identifiers. It distinguishes transfer, NTA, address, runaway, no-contact, and confirmed missing-child categories. Its own evidence packet records unresolved primary-source reconciliation and unverified leads, including the Georgia 78 figure and a later "located" claim. Texas FY2023 sponsor-release figure 16,394 is recorded as a secondary tabulation pending verification against original ACF/ORR data. Source-content hashes remain outstanding in the cited ledger snapshot.

Those statements describe the repository's recorded research status, not a new independent verification of every source in this packet. Before external reliance, refresh each primary source, reproduce the relevant extraction, and record exact source bytes and content hashes.

## 7. Safe oversight questions

Questions for a future, counsel-reviewed oversight process may include:
- Which agency owns the duty to confirm location and welfare after each custody transfer or sponsor release?
- What constitutes a completed, documented welfare check, and how is it distinguished from an attempted contact?
- How are unreachable caregivers, returned mail, address defects, and failed contacts escalated?
- Which agency systems exchange records, under what authority, and with what audit trail?
- How are duplicate records reconciled across agencies without exposing identities?
- What independent review checks that a "located" status means contact and welfare were actually confirmed?
- What retention schedule applies to each record series, who is the custodian, and what authorization is required before transfer or destruction?
- What accessible, language-appropriate route exists for families to correct errors or report a concern safely?

Do not publish security-sensitive operational details, precise locations, unredacted records, or methods that could facilitate evasion, exploitation, or targeting.

## 8. Claims guard

Allowed:
- "This is a public-source oversight ledger."
- "The ledger distinguishes administrative measures from confirmed missing-child determinations."
- "The source and denominator for this figure remain unresolved."
- "A welfare check is not established by an attempted contact alone."

Prohibited unless supported by a defined, deduplicated primary source:
- "X children are missing" based on no-contact, unserved NTA, address defect, runaway, or custody-transfer totals.
- "X children were located" without a reproducible cohort, unique-child deduplication, contact evidence, and independent welfare standard.
- Claims that a named person, sponsor, family, route, city, or institution is involved in trafficking absent adjudicated, appropriately scoped evidence.
- Claims that this project has found, rescued, protected, or returned a child.
- Any implication that this ledger is an emergency service or that families should submit private case information here.

No "lives saved" or rescue-success claim is authorized.

## 9. Proposed deliverables — research only

1. A source register with stable IDs, exact scope, provenance, and separate metadata/content hashes.
2. A definitions register with non-interchangeable units and cohort rules.
3. A gaps register that names missing source evidence, not missing children.
4. A public oversight brief that reports only aggregate, sourced facts and uncertainty.
5. A private-by-design referral note explaining official channels without collecting the case.
6. An independent review checklist for every public number and every proposed public statement.

No live case database, public tip submission, contact list, geolocation layer, or child-level identity system is proposed.

## 10. Launch and publication gates

- [ ] Child-safeguarding and privacy counsel review this protocol and applicable reporting obligations.
- [ ] Independent child-protection professional reviews the referral and do-not-collect rules.
- [ ] Every quantitative claim is refreshed against primary sources, with exact cohort/denominator and extraction record.
- [ ] Data minimization and source-retention policy is approved; no private case data is retained.
- [ ] Security review confirms there is no child-level intake endpoint, analytics, telemetry, or accidental logging.
- [ ] Public communications are reviewed for re-identification and operational safety.
- [ ] Zach approves exact version, audience, destination, and publication/send action separately.

**Current status:** no case intake; no outreach; no public post; no agency submission; no child-level data. This packet is not approved to send or publish.

## 11. Zach's decisions required

1. Confirm whether the packet is intended only for internal oversight/research or for a future formal submission.
2. Approve the specific audience and legal review path before naming recipients.
3. Approve any final quantitative claims only after primary-source refresh and independent review.
4. Provide exact written approval of the complete final text, recipient, channel, and attachments before any send or post.

**Approval state:** NOT APPROVED TO SEND OR PUBLISH.
