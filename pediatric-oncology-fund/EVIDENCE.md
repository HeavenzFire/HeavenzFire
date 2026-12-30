# P1 Pediatric Oncology Family Relief — Evidence Packet

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/p1-pediatric-oncology-family-debt-20261214  
**Evidence snapshot:** 2026-12-14  
**Pull request:** https://github.com/HeavenzFire/HeavenzFire/pull/356 (draft; open; unmerged)

## Baseline audit — existing iterations preserved

- PR #327: merged into main; GitHub merge commit `3c40a5aa96ba5d3ec54322bd8b3d8b01d4da5d2`. It added the first family-fund audit baseline.
- PR #331: merged into main; head `2779ca38efcd2d6d6ea820c204db342cac889422`; GitHub merge commit `c80cebaffa97173c4ee117bd8bb3d8b01d4da5d2`. It expanded the audit with financial-record caveats, family access controls, service targets, fund traceability and legislative analysis.
- Existing audit file: `docs/audits/W5-pediatric-oncology-family-fund-audit.md`. It documents the unresolved foundation identity, distinguishes research/hospital charity care/household assistance, and records why hospital diversion is not established by the evidence.
- Existing design choices retained: five-minute median application target; 48-hour eligibility decision target; 24-hour payment-initiation target after approval; direct-to-family payment choice; human review for ambiguity; no automatic denial for conventional-document or banking barriers; privacy-preserving aggregates; source-to-family dollar traceability.
- Existing audit is research/design evidence, not a launched assistance program.

## New branch implementation

Files added:
- `pediatric-oncology-fund/core.py`
- `pediatric-oncology-fund/test_core.py`
- `pediatric-oncology-fund/config.example.json`
- `pediatric-oncology-fund/README.md`
- `.github/workflows/pediatric-oncology-fund.yml`
- `pediatric-oncology-fund/EVIDENCE.md` (this file)

### Claimed vs measured

| Item | Claimed target / intent | Measured evidence |
|---|---|---|
| Geography | Texas or national selectable without code rewrite | Config supports TEXAS, NATIONAL, UNDECIDED; example remains UNDECIDED |
| Foundation identity | Zach chooses; no inferred identity | Example has null name and identity confirmation false |
| Intake / eligibility | Human-first, no automatic rejection on ambiguity | Unit tests assert pending/human-review states |
| 72-hour family-pay | 0–4h triage, 48h decision, initiate by 72h when approved/funded/verified/rail-ready | Clock helper tested; no live case timing or operational SLA measured |
| Payment | Family-selected ACH/prepaid/wallet/check; dual control | Dry-run gate tested; execution hard-disabled; no provider integration |
| Fund accounting | Append-only, idempotent, traceable events | In-memory hash-chain/idempotency tests pass; not production double-entry accounting |
| Privacy | No PHI in code/logs; minimum verification and segregated vault | Reference data model uses pseudonymous case tokens; no production vault, encryption, BAA or PHI pipeline exists |
| Anti-fraud | Human review, duplicate prevention, dual control | Basic idempotency and distinct-approver checks tested; no live fraud model or operational control audit |
| Tests | 11 standard-library unit tests plus JSON parse check | GitHub Actions run 49400083988 completed success; job steps "Run unit tests" and "Validate example config" both succeeded |
| Independent technical verification | Required before merge | Not performed / not evidenced |
| Zach approval | Required before launch | Not performed / not evidenced |
| Production readiness | Not asserted | No deployment, contact, public posting, fund custody, or payment executed |

## Exact GitHub evidence

- Base branch main at branch creation: `66180596f89f7fa2cdbfd37a0504a210920c09c4`.
- Implementation commit before this evidence packet: `c591823edc3bc66062ae2988dfc7afe90db906f6`.
- CI run: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400083988
- CI conclusion: success; run completed. The run head was `c591823edc3bc66062ae2988dfc7afe90db906f6`. This CI run predates the evidence-packet-only commit and therefore does not validate this final documentation commit; workflow will rerun on the branch push.
- PR #356: draft, open, unmerged; base main; head branch above; no merge commit.
- Branch contains only additive files; main was not modified by this task.

## Hard boundaries and remaining blockers

No funds were transferred; no bank/payment provider was contacted; no families, hospitals, foundations or donors were contacted; no public communication was posted; no deployment occurred.

Still required:
1. Zach confirms the foundation's legal identity and whether geography is Texas-only or national.
2. Governing entity/board authority, tax status, authorized signers, fiscal sponsor/banking, donor restrictions and approved award policy.
3. Counsel/privacy officer determines HIPAA and state-law applicability; privacy impact assessment; BAAs where required; production encryption, access controls, retention, incident response and breach procedures.
4. Payment-provider due diligence, family-safe payment methods, fees, settlement and returns handling, and explicit authorization.
5. Staff coverage and measured performance for 4/48/72-hour service targets.
6. Named independent technical review, followed by Zach's explicit approval. This PR must remain unmerged until authorized.

**Status:** Tested reference implementation and consolidated design packet; not a launched, legally cleared, payment-capable, or independently verified service.
