# Receipt and delivery workflow — internal

## Receipt record
- Job ID:
- Payer display name:
- Invoice / transaction reference (store locally; do not put sensitive payment data in Git):
- Payment date and cleared status:
- Gross received:
- PayPal fee actually charged:
- Refund / dispute amount:
- Net received:
- Scope accepted:
- Intake complete timestamp:
- Delivery due (two business days after both payment clearance and complete intake):
- Report delivered timestamp:
- Upgrade credit expiry (14 calendar days after original payment):

## Delivery gates
1. Independently confirm cleared payment in the account owner’s PayPal.
2. Obtain completed approved intake and written scope acceptance.
3. Start the two-business-day clock only when both gates are satisfied.
4. Perform the manual public-page review only; do not log in, submit forms, scan, or access private data.
5. QA the evidence, URLs, timestamps, severity rationale and limitations.
6. Zachary approves the report before delivery.
7. Deliver report and dated receipt; record gross, actual fee, refunds and net in the local job ledger.
8. Offer the optional $199 Pilot with $79 credit within 14 calendar days.

## Disputes and refunds
Pause undelivered work when a payment is reversed, held or disputed. Preserve truthful records and respond only through PayPal's official dispute process. Do not promise a refund has occurred until PayPal confirms it. Apply the written refund terms and applicable law.

**Hard rule:** no delivery work before cleared payment. Actual revenue remains zero until cleared funds are received and reconciled.
