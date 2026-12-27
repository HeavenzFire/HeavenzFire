# Inventor-first patent, provenance, and licensing — working draft

**Owner / attribution:** Zachary Dakota Hulse (HeavenzFire)  
**Status:** WORKING DRAFT ONLY — NOT FILED, NOT PUBLISHED, NOT SENT, NOT LEGAL ADVICE  
**Repository boundary:** branch-only; no main changes, no merge.  
**Confidentiality:** This document describes a proposed system at an architectural level. Do not place private invention disclosures, personal identifiers, signatures, or confidential evidence in Git.

## 1. Purpose and governing principle

Build an inventor-first evidence and licensing system that lets creators preserve a verifiable chronology of technical disclosures, contributions, ownership assertions, access decisions, license grants, corrections, and disputes without transferring control of their work to the registry operator.

The system is an evidence and rights-management layer. It is **not** a patent office, a substitute for a patent application, a government recognition program, or an adjudicator of inventorship, ownership, novelty, priority, infringement, or enforceability.

The registry must not represent a timestamp, hash, repository commit, or public entry as creating statutory patent rights. It records what was submitted, by whom (as asserted or verified at a stated assurance level), when the system recorded it, and whether the evidence chain remains intact.

## 2. Proposed system architecture

### 2.1 Owner-controlled disclosure vault

- Store disclosure bodies in an owner-controlled encrypted vault, not in a public repository.
- The registry stores a canonical content commitment (SHA-256), media type, version identifier, provenance references, and access policy.
- A hash proves equality/integrity against the bytes later presented; it does not prove when those bytes were invented or who invented them.
- Support private, sealed, counsel-only, collaborator-shared, and deliberately public states. Public release must require an explicit owner action and a warning about patent consequences.

### 2.2 Evidence and chronology ledger

- Canonicalize record envelopes and normalize recorded timestamps to UTC.
- Append hash-linked events for creation, versioning, contributor assertions, assignment assertions, access grants, access revocation, license events, challenges, corrections, and export.
- Never rewrite a prior event. Corrections are new events that point to the challenged record and preserve the original.
- Distinguish client-supplied time, server receipt time, and independently trusted timestamp evidence. Do not call a local clock or Git commit an independent timestamp authority.
- Add optional detached digital signatures and an independent timestamp authority in a later, separately reviewed slice. Keep signing keys outside Git and outside the registry database.

### 2.3 Inventor and contributor record

- Record each person's asserted contribution, relevant dates, technical subject matter, supporting evidence references, and whether the assertion is disputed.
- Preserve the history of changes and counterevidence. Never silently promote a contributor to inventor, remove a contributor, or infer legal inventorship from a role label or percentage.
- Assignment, employment, contractor, university, government-funding, and joint-development terms must be represented as separate evidence-backed assertions.
- Only a competent legal process and applicable law can determine disputed inventorship or ownership.

### 2.4 License and permissions ledger

Each versioned grant should identify, where applicable:
- licensor and licensee;
- exact covered work/version and included evidence;
- field of use, permitted acts, territory, duration, exclusivity, and sublicensing;
- fees, royalties, reporting, audit rights, payment milestones, and taxes;
- confidentiality, attribution, modification, derivative-work, and patent-rights clauses;
- termination, cure, survival, dispute venue, governing law, and amendment rules;
- the exact signed agreement and signature-verification evidence.

A registry status is not itself a signed contract. The system must distinguish a draft offer, an accepted grant, an expired grant, a revoked credential, and a legally terminated license. Counsel-reviewed jurisdiction-specific agreements are required before production use.

### 2.5 Anti-extraction and access audit

- Default to no platform-wide license, no model training, no sublicensing, no public disclosure, and no bulk export.
- Enforce least-privilege access, purpose limitation, explicit consent, expiry, revocation, and per-object authorization.
- Record access decisions and exports with actor, scope, policy version, timestamp assurance, and result.
- Provide an owner-readable access history and a portable export.
- Do not claim that logging alone prevents copying. Technical controls reduce risk; contracts, security, and enforcement remain separate.

### 2.6 Dispute and evidence export

- Preserve challenges, counterevidence, corrections, objections, and unresolved status.
- Export canonical records, event chains, signatures, timestamp tokens, source references, and verification instructions in an open format.
- A verifier must be able to recompute hashes independently without contacting the registry operator.
- Exports must identify missing evidence and assurance limits instead of filling gaps with inferred facts.

## 3. Potential technical subject matter for prior-art review

The following are candidate areas for counsel and patent-search review, **not claims of novelty or patentability**:

1. A versioned disclosure-evidence envelope that binds a content commitment to provenance, inventor/contributor assertions, and a separately identified timestamp-assurance level.
2. An append-only event protocol that preserves challenged and corrected contribution/assignment assertions without overwriting the historical record.
3. A consent-gated access and licensing state machine that binds each grant to an exact work version, permitted scope, expiry, revocation state, and independently verifiable evidence bundle.
4. A portable verification/export format that carries the record chain, signatures, timestamp evidence, and unresolved disputes while minimizing disclosure of the underlying confidential work.

A patent search must compare these concepts against prior patent publications, papers, source code, standards, public products, and other prior art. Software eligibility, novelty, nonobviousness, written-description, enablement, inventorship, ownership, and claim-scope issues require qualified patent counsel. Broad claims to generic hashing, timestamps, databases, blockchain, or licensing registries are not assumed to be patentable.

## 4. U.S. patent pathway — decision sequence, not a filing instruction

1. **Preserve confidentiality and facts.** Inventory every public disclosure, offer for sale, public use, demonstration, repository exposure, and third-party disclosure; record exact dates, audiences, and materials. Do not assume a U.S. grace period preserves foreign rights.
2. **Identify the actual invention.** Separate the potentially patentable technical mechanism from business goals, legal policy, and ordinary administrative recordkeeping.
3. **Search prior art.** Search USPTO Patent Public Search and relevant non-patent literature. Preserve search terms, dates, results, and counsel's assessment.
4. **Confirm inventorship and ownership.** Identify every natural person who contributed to conception of each claimed subject matter. Review employment, contractor, collaboration, funding, and assignment obligations before naming applicants or inventors.
5. **Prepare a complete disclosure.** A provisional application must include a written description that supports the subject matter for which priority is later claimed; include necessary drawings, embodiments, alternatives, data structures, protocols, and examples. A thin placeholder or hash-only entry is not a substitute for an enabling disclosure.
6. **Evaluate a provisional application.** A U.S. provisional application is not examined on the merits and does not itself become a patent. The corresponding nonprovisional application generally must be filed within 12 months to claim its benefit. The 12-month deadline is not an ordinary extension.
7. **Prepare and file a nonprovisional application if justified.** Claims, abstract, specification, drawings, inventor declarations, fees, and formalities must be prepared under the applicable rules. A provisional does not reserve unsupported subject matter.
8. **Prosecute and maintain.** Respond to Office Actions, pay required fees, correct inventorship/ownership issues through lawful procedures, and track maintenance obligations if a patent issues.

### Fee and timing reference (checked December 27, 2026)

- USPTO's current fee schedule lists the basic provisional filing fee as **$325 regular / $130 small entity / $65 micro entity**. This is only the basic filing fee; eligibility and additional fees must be checked at the time of filing.
- Nonprovisional utility applications also have search and examination fees and other possible fees; do not estimate an all-in cost from the basic filing line alone.
- USPTO's FY 2026 dashboard reports average first Office Action pendency of **20.5 months** and traditional total pendency of **28.8 months**. These are historical averages, not a promise for any particular application.
- No attorney fee, search vendor cost, drawing cost, filing budget, or prosecution budget is estimated here.

## 5. Government and public-interest recognition lane

- The USPTO remains the authority for U.S. patent examination, application records, and statutory patent determinations. A private registry cannot compel USPTO recognition or alter statutory priority rules.
- A compliant third-party preissuance submission under 35 U.S.C. 122(e) / 37 CFR 1.290 can provide patents, published patent applications, or other printed publications of potential relevance to a pending application, with a concise relevance explanation and within the rule's deadlines. It is not a general mechanism for registering an inventor's work or granting priority.
- A proposed legislative concept may be developed under the working title **Inventor Rights, Provenance and Licensing Recognition Act**. Any draft must preserve USPTO authority, avoid creating a competing patent register, distinguish evidentiary provenance from statutory rights, protect confidential disclosures, require due process for disputes, and avoid false claims of government endorsement.
- Any congressional or agency engagement remains outside this draft. No person or office has been contacted.

## 6. Proposed initial record schema

Minimum fields:
- schema version and immutable record identifier;
- work/version identifier and content type;
- SHA-256 content commitment and canonicalization version;
- recorded UTC time plus explicit timestamp-assurance class;
- provenance references and custody notes;
- inventor/contributor assertions and dispute flags;
- ownership/assignment assertions and source references;
- disclosure status and access policy version;
- append-only event sequence, previous-event hash, event hash;
- optional detached signature and trusted timestamp token references;
- verification status, known gaps, and export manifest.

Never store private disclosure payloads, passwords, API tokens, private signing keys, or unnecessary personal identifiers in Git.

## 7. Implementation status and acceptance gates

**Already implemented on the working branch:** canonical JSON hashing, SHA-256 content commitment, UTC timestamp normalization, append-only hash-linked evidence events, and integrity verification. Synthetic test evidence for the first registry slice: 5 passed / 0 failed in Actions run 52144707358; artifact SHA-256 `d3cc7771493c893df04c0bb26fb600f3bb89fc6d438a3239e1d178dae7422d31`.

**Not yet established:** trusted external timestamping, identity proofing, digital-signature verification, secure disclosure vault, ownership adjudication, attorney-reviewed license templates, independent security review, USPTO filing, government recognition, enforceable commercial agreements, or production deployment.

Release gates:
- independent prior-art and patent-eligibility review;
- inventor/contributor assertion and correction-history tests;
- license state-machine tests, including expiry, revocation, and disputed grants;
- access-control and bulk-extraction negative tests;
- independent export verification and key-rotation/revocation tests;
- privacy and security review;
- counsel review of all templates and public statements.

## 8. Explicit non-actions

This is a planning and drafting artifact only. No provisional or nonprovisional application has been prepared for filing, submitted, or paid for. No agency, congressional office, attorney, investor, licensee, or other external party has been contacted. No confidential invention disclosure is included in this repository.
