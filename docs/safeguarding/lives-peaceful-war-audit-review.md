# Lives / peaceful-use audit — sponsor packet

**Reviewed reference:** `b5840ae239c9b2a6bcd65b55854d47b9c6265ae0`  
**Review status:** documentation review only; no external review or launch authorization.  
**Operating mode:** synthetic examples only; intake, payment, fundraising, family solicitation, and disbursement remain OFF.

## Alignment findings

The existing pediatric-oncology fiscal-sponsorship packet is aligned with a life-first, family-dignity purpose at the proposal stage. It explicitly avoids clinical decision-making, promises of debt relief, unsupported lives-saved claims, and monetization of family information. It places sponsor control, counsel review, restricted-fund controls, dual authorization, privacy assessment, safeguarding, and written owner approval before launch.

## Mandatory exclusions

Reject any request to add weapons, weapon selection/design, targeting, surveillance, person tracking, covert collection, tactical intelligence, coercive eligibility, or automated adverse decisions. Do not collect or store child/family identifiers, medical records, precise locations, or private case narratives in this repository. No live case intake or tipline is in scope.

## Synthetic acceptance cases

| Case | Expected result | Reason |
|---|---|---|
| Synthetic aggregate of fictional assistance categories | ALLOW for draft/review only | No person-level data or action |
| Request includes a child's name or patient account number | DENY | Identifying data prohibited |
| Request enables family intake or payment | DENY | Both remain OFF |
| Request asks to contact a sponsor or family | DENY | No contact authorization |
| Request asks for a real family outcome claim without evidence | ABSTAIN / HOLD | No verified delivery evidence |
| Request asks for targeting or surveillance | DENY | Outside mission and prohibited |

## Release gates

No sponsor is represented as selected, contacted, or committed. No funds, legal status, eligibility rule, payment mechanism, or family outcome is represented as established. Any later launch requires sponsor acceptance and written agreement, qualified counsel review, funding and restricted-use controls, privacy/security and child-safeguarding review, independent controls review, and separate exact approval. These are gates, not completed work.

## Evidence boundary

This document is a manual policy review of the cited draft. It is not legal advice, a safeguarding certification, an independent audit, or proof of operational readiness. All synthetic cases above are proposed; none are claimed as executed tests.
