# Q21 — Own Finance & Pediatric Fund Accounting Design

**Status:** design and validation scaffold; not production accounting software.
**Scope:** bookkeeping records and control design only. No money movement.

## Non-negotiable boundaries

- No bank credentials, bank feeds, payment processors, ACH, wires, cards,
  custody, disbursement, transfers, or financial-account connectors.
- No real donor, child, patient, beneficiary, or bank data in fixtures.
- Use synthetic IDs and integer minor-unit amounts in tests.
- This design does not establish nonprofit, tax, grant, or charitable compliance.
  Obtain review from a qualified nonprofit accountant and Texas counsel before
  operational use.

## Double-entry model

Each journal has a unique ID, effective date, description, source-document
reference, creator, and at least two postings. Each posting has an account,
debit/credit side, positive integer minor-unit amount, fund, and optional
program/grant/restriction dimensions. A journal is accepted only when total
debits equal total credits. Posted entries are immutable; corrections use
reversing and replacement entries with cross-references, never silent edits.

## Pediatric fund dimensions

Track separately:
- Fund: unrestricted general, donor-restricted pediatric, grant-restricted,
  board-designated (not donor-restricted), and any separately required fund.
- Program: synthetic program code such as CHILD-WELLNESS or FAMILY-SUPPORT.
- Grant: award identifier, award period, allowable-cost rules, budget and
  reporting basis.
- Restriction: donor instrument / award clause reference, purpose, time limit,
  release condition, and evidence location.

Never treat a board designation as a donor restriction. Never use restricted
resources for a different purpose merely because cash is pooled. A restriction
release requires documented satisfaction of the donor/award condition and
independent approval.

## Minimum chart-of-accounts design

| Code | Account | Fund |
|---|---|---|
| 1000 | Cash - operating (book balance only) | GENERAL |
| 1100 | Grant receivable | GENERAL |
| 2000 | Accounts payable | GENERAL |
| 3000 | Unrestricted net assets | GENERAL |
| 3100 | Restricted pediatric program net assets | PEDIATRIC |
| 4000 | Unrestricted contributions | GENERAL |
| 4100 | Restricted pediatric contributions | PEDIATRIC |
| 5000 | Pediatric program expense | PEDIATRIC |
| 5100 | Administration expense | GENERAL |

Illustrative only. A qualified accountant must tailor the chart to the entity,
its reporting framework, awards, and actual activity.

## Example accounting patterns (illustrative only)

1. Unrestricted contribution recognized: debit contribution receivable/cash
   book account; credit unrestricted contribution revenue.
2. Donor-restricted pediatric contribution recognized: debit receivable/cash
   book account; credit restricted contribution revenue, tagged to the
   pediatric purpose and donor instrument.
3. Eligible pediatric cost incurred: debit pediatric program expense; credit
   accounts payable, tagged to program and grant.
4. Release from restriction: record only when the documented restriction is
   satisfied, with an approved, traceable reclassification. Do not infer a
   release from spending alone without evaluating the applicable accounting
   rules and donor terms.

The software scaffold validates journal balance and selected fund dimensions;
it does not implement revenue recognition, restriction-release accounting,
grant allowability, accrual policy, or financial statements.

## Controls and segregation of duties

- Maker/checker: preparer cannot approve their own journal or restriction release.
- Role separation: chart administration, journal preparation, approval,
  reconciliation, and period close are distinct permissions.
- Monthly bank reconciliation is an external human/accountant procedure;
  this software does not connect to banks or assert that book cash equals cash.
- Grant budgets and actuals reviewed by program and award; exceptions logged.
- Donor restriction register reconciled to ledger balances and source documents.
- Close checklist: cutoff, accrual review, receivable/payable support,
  restriction rollforward, grant reconciliation, variance review, approval,
  locked period, and retained evidence.
- Audit log records actor, timestamp, action, reason, prior/new references;
  never store secrets or unnecessary child/person data.

## Evidence naming

Use:
`Q21_<YYYYMMDD>_<AREA>_<ARTIFACT>_<SEQ>.<ext>`

Examples:
- `Q21_20261214_LEDGER_UNIT-TESTS_001.txt`
- `Q21_20261214_FUNDING_RESTRICTION-REGISTER_001.csv`
- `Q21_20261214_CLOSE_RECONCILIATION_001.pdf`
- `Q21_20261214_AUDIT_APPROVAL-LOG_001.json`

Evidence packets should record repository, branch, commit SHA, test command,
exit code, timestamp, fixture scope (synthetic), and reviewer. Never include
donor banking details or identifiable pediatric records.

## Acceptance gates

- [ ] Balanced journals accepted; unbalanced journals rejected.
- [ ] Duplicate IDs, invalid amounts, unknown/inactive accounts rejected.
- [ ] Fund/account mismatches rejected.
- [ ] Restricted entries require program and restriction dimensions.
- [ ] Reversal/correction workflow and immutable audit history implemented.
- [ ] Role/approval and period-close controls independently reviewed.
- [ ] Accountant and counsel review completed before real-world use.
- [ ] Muse verification and Zach approval recorded before any merge.

## Current implementation limits

The initial Python module is an in-memory validation scaffold, not a database,
general ledger, financial statement generator, reconciliation engine, or
compliance determination. No external financial service is called.
