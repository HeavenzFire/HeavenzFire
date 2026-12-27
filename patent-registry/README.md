# Inventor-first prior-art and licensing registry

This is an evidence and rights-management system, not a patent office. It is intended to give inventors a portable record of disclosures, timestamps, content commitments, provenance, ownership assertions, licensing choices, access decisions, and disputes.

## Principles
- Preserve inventor and contributor assertions and their correction history; do not silently transfer ownership to the platform.
- Treat hashes and timestamps as evidence of recorded data integrity and chronology, not legal conclusions.
- No platform-wide license, sublicensing, public disclosure, model training, or bulk extraction by default.
- Export canonical records and event chains in documented formats.
- Preserve challenges, counterevidence, corrections, and unresolved states.
- Commit only code, schemas, and synthetic fixtures. Never commit confidential invention disclosures, personal identifiers, credentials, or private evidence.

## First implementation
`record.mjs` creates a canonical record envelope, normalizes UTC timestamps, hashes disclosure payloads, hashes the envelope, and appends hash-linked evidence events. It stores a content hash and provenance reference, not the disclosure body.

## Delivery slices
1. Prior-art capture and integrity chain.
2. Inventor/contributor and ownership assertion history.
3. Versioned license terms and attorney-reviewed templates.
4. Anti-extraction policy, access controls, and audit.
5. Dispute, counterevidence, chronology, and export bundles.

## Legal limits
A registry entry is not a government-issued patent and does not grant statutory patent rights. A timestamp/hash record does not substitute for a patent application, prosecution, or legal determination. Inventorship and ownership depend on facts and applicable law; this system records assertions and evidence, not adjudications. Licensing templates are starting points and require qualified counsel review for the relevant jurisdiction and transaction. This project does not provide legal advice. Consult a patent attorney and the USPTO about statutory rights, filing strategy, deadlines, disclosure consequences, and ownership issues.

## Status
Synthetic software tests only. No USPTO filing, government recognition, independent timestamp authority, trusted third-party signature, commercial license, legal review, or production deployment is claimed.
