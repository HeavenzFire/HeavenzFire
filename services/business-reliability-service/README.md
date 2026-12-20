# HeavenzFire Website Reliability & Customer-Journey Recovery Service (prototype)

**State:** local prototype; not deployed, not published, not offered for sale.  
**Actual revenue:** $0.00 verified.  
**Execution model:** one queue slot; sixteen sequential specialist functions; no claim of sixteen-way throughput.  
**Network policy:** offline by default. The worker has no built-in network fetcher. An online public-page check is possible only when intake explicitly sets `onlinePublicCheckApproved: true`, scope is `public_page_review`, and the caller injects an approved `publicPageCheck` adapter. Synthetic tests use no real business or network requests.  
**Mining:** disabled; no mining code or process is started.

## Run tests

Node.js 20+; no third-party dependencies.

```sh
node --test test/service.test.cjs
```

## Run synthetic end-to-end demonstration

```sh
node run-synthetic.cjs
```

This writes `reports/synthetic-demo-report.md` and `reports/synthetic-demo-result.json`. The fixture is synthetic and must not be represented as a customer assessment.

## Worker contract

Intake fields: `businessName`, `url`, `contact`, explicit boolean `authorization`, and `scope`. Supported scopes:

- `public_page_review`: unauthenticated public-page review; can run without active-testing authorization.
- `authorized_active_test`: refused unless `authorization: true`.
- `consented_lead_data_review`: requires `authorization: true` and `consentEvidence: true`; this service does not send messages or contact leads.

Job states are `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`. Queue concurrency is hard-coded to one. A stage may be retried once only when it explicitly marks an error `retryable: true`; QA failures are terminal and retain a draft report. Every stage emits structured output and timing. Job records include timestamps, duration, stage timings, retry count, estimated compute/API cost, draft price, projected revenue fields and actual revenue (always zero until a real payment is separately verified).

## Sixteen stages

1. Discovery
2. Buyer requirements
3. Public-page inspection
4. Reliability analysis
5. Security evidence
6. Performance review
7. Customer journey
8. Consented lead-data review
9. Remediation planning
10. Report generation
11. Independent QA gate
12. Documentation
13. Cost accounting
14. Risk and policy review
15. Revenue verification
16. Delivery readiness

These are deterministic workflow functions, not sixteen independent model workers. Model inference is not required for this synthetic demonstration.

## Dashboard

Open `dashboard.html` in a modern browser. It imports the exact shared `src/profitability.js` module used by Node tests. Inputs are saved only to browser `localStorage`; there are no analytics or network calls. Dashboard status values (16 roles configured, orchestrator/PeerLink reported online, concurrency 1, zero connected inference workers, mining disabled) are static labels copied from the user-provided status, not live telemetry.

## Safety and launch limits

- No real business was targeted in tests.
- No outreach, signup, spending, publishing, external message, deployment, payment, or customer-data collection was performed.
- Public-page-only does not authorize active scanning, form submission, authenticated access or load testing.
- Customer authorization is mandatory for active testing and any non-public data access.
- Consent, opt-out and suppression evidence are required before any lead-data review; outbound messaging is not part of this service.
- The report is an evidence review, not a security certification or guarantee.
- Draft offer and terms are in `offers/OFFER-DRAFT.md`; they require approval and professional review before commerce.
