# HeavenzFire invoice delivery workflow

## Purpose

Generate a customer-facing, printable invoice from the local receivables ledger. This is an invoice/request for payment, not a payment processor, bank integration, or proof that funds cleared.

## Offline workflow

1. Issue the invoice in the local ledger:
   `npm run payments -- issue HF-001 79 "Website Reliability Review" customer-001`
2. Optionally create a local-only `payment-instructions.local.json` beside `payment-console.cjs`:
   ```json
   {
     "payeeName": "Your legally authorized payee name",
     "paymentInstructions": "Insert only verified instructions for an account you are authorized to use.",
     "contact": "Your billing contact",
     "dueDate": "YYYY-MM-DD"
   }
   ```
   The file is operator-managed and must not be committed. Alternatively set `HF_PAYMENT_INSTRUCTIONS_PATH` to a local file. Supported keys are exactly `payeeName`, `paymentInstructions`, `contact`, and `dueDate`.
3. Export the invoice:
   `npm run payments -- invoice HF-001`
   The default output is `data/invoices/HF-001.html`. Open it locally and use the browser's print dialog or save as PDF. An optional output path can be supplied; existing files are never overwritten.
4. Record an incoming payment intent only after the customer says they have initiated payment:
   `npm run payments -- intent HF-001 bank_transfer HF-001`
5. Independently verify cleared funds against the authorized receiving account, then record settlement using the existing `verify` command. Only then can the ledger issue a receipt.

## Safety and accuracy boundaries

- No bank details, account numbers, payment links, QR codes, card fields, credentials, or payment-provider integrations are included.
- If no local instruction file exists, the invoice tells the customer to contact the issuer for verified instructions.
- The invoice reflects ledger status: unpaid, payment pending, paid, or void. Exporting an invoice never changes ledger state.
- A receipt is distinct from an invoice and remains unavailable until settlement is independently verified.
- The local instruction file may contain sensitive receiving instructions. Keep it outside version control and share invoices only with their intended recipient.
- This prototype does not verify legal entity authority, banking eligibility, tax treatment, or payment-network compliance.
