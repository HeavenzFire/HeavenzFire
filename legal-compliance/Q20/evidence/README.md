# Q20 evidence protocol

Evidence records are auditable work products, not certificates of legal compliance.

## File naming

Use:

`Q20_<AREA>_<REQUIREMENT-ID>_<YYYY-MM-DD>_<ARTIFACT>_<STATUS>.<ext>`

Examples:
- `Q20_ENTITY_TX-ENTITY-001_2026-12-14_sos-form202-instructions_RESEARCH.md`
- `Q20_PRIVACY_PRIV-CHILD-001_2026-12-14_counsel-memo_EVIDENCE-PENDING.pdf`
- `Q20_GOV_GOV-BOARD-001_2026-12-14_board-policy-approved_VERIFIED.pdf`

Never place child names, patient identifiers, donor account details, personal addresses, dates of birth, medical records, credentials, or other sensitive data in filenames or public repository evidence.

## Evidence metadata

Each evidence item should record:
- Requirement ID and area.
- Artifact title and source URL or issuing authority.
- Issued/effective date and retrieval date.
- Jurisdiction and activity covered.
- Responsible owner and independent human reviewer.
- SHA-256 digest for retained immutable evidence.
- Status and explicit limitations.
- Next review date / triggering event.

## Approval

- AI may draft research, checklists, schemas and tests.
- A qualified attorney/tax professional must review legal conclusions and filing choices.
- Human owner must confirm facts, execute filings, approve policies and retain original evidence.
- Muse performs independent technical/evidence verification.
- Zach provides final project approval.
- No AI-generated status alone may be marked VERIFIED.
- No merge to main is authorized by this work item.

## Privacy

Keep actual child, family, patient, donor and employee records out of this repository. Store sensitive source documents in an appropriately access-controlled system; commit only redacted evidence metadata and non-sensitive policy artifacts.
