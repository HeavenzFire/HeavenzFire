# Financial control invariants

**Current invariant: PAYMENT EXECUTION DISABLED.** No payment, transfer, disbursement, bank integration, or financial transaction is implemented or authorized in this increment.

## Required separation
- Eligibility/review decisions are not payment instructions.
- No single principal may authorize a future restricted-fund disbursement.
- Any future financial action requires separately designed authorization, independent verification, restricted-fund accounting, reconciliation, and dual control.
- Conflicts of interest and related-party decisions require disclosure and independent review.
- No spending or payment credentials are stored in this repository or used by these tests.

## Synthetic test expectations
- PAYMENT_EXECUTION_ENABLED remains false.
- A decision of ALLOW can authorize only the explicitly scoped nonpayment review.
- Unknown, malformed, replayed, expired, or conflicting authorization cannot advance a financial action.
- Missing reconciliation evidence blocks closure.
- No test fixture initiates a payment or external financial request.

## Release gate
Any proposed payment capability requires a separate threat model, legal/accounting review, explicit user approval, independent security assessment, and new written authorization. This document does not enable such capability.