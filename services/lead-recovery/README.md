# HeavenzFire Lead Recovery — isolated prototype

**Status:** design + deterministic in-memory prototype only. Not deployed, not connected to a telephone provider, not approved for live customer data, and not offered for sale.

## Product boundary

Capture an eligible missed-call event, preserve only an opaque reference to separately encrypted contact data, place a callback request into a human-owned queue, and count recovery only after a human logs a qualifying two-way conversation. A conversion is a separate later event.

This module does not place calls, send texts, record audio, transcribe calls, contact customers, provide professional advice, or make eligibility/safety decisions.

## Important system boundary

A missed-call event exists only if the phone system delivers it to an integration. A local application cannot recover a call that never reaches it.

- **Local PBX path:** a local PBX/CTI adapter may enqueue an event while the office LAN and local power are available, even if WAN access is down. This must be demonstrated against the actual PBX.
- **Hosted-phone path:** if the hosted provider cannot deliver events during a WAN outage, the local app cannot see those calls. Use the provider's independently configured voicemail or an alternate published number as the fallback.
- **Power failure:** local intake requires power; UPS capacity and graceful shutdown are deployment-specific.
- **Provider metadata:** carriers and phone providers necessarily process call-routing metadata. "No added app telemetry" does not mean the telephone network has zero metadata or that the service controls provider retention.

## First customer segment

Start with a small trades office. Do not start with dental or law workflows. CPA is a later option after a separate data-minimization review. This is a risk-reduction sequencing recommendation, not a claim about local demand.

Initial intake should collect only:
- provider event ID and office/tenant ID;
- event timestamp and channel;
- callback permission state and exact disclosure version;
- opaque contactToken issued by a separately reviewed encrypted contact vault;
- optional broad service category selected from a fixed list.

Do not collect raw phone numbers, email addresses, home addresses, payment data, health information, legal facts, tax details, audio, transcripts, or open-ended narratives in this module.

## Consent and callback policy

REQUESTED means the caller affirmatively asked the office to return this missed call for the stated purpose, and the capture mechanism recorded when and under which disclosure version. It is not consent for marketing, automated dialing, texts, recording, or unrelated future contact.

- REQUESTED: eligible for a human callback queue if an opaque contact token exists.
- DECLINED: suppress callback; do not create a queue item.
- UNKNOWN: abstain; route to manual review without a callback action.
- A caller's later stop/withdrawal request must suppress future attempts immediately and be retained as a suppression event in the production system.
- No automated outbound calls or texts in this prototype. Any later automation requires a separate legal review of the exact technology, purpose, destination, consent evidence, revocation handling, and applicable federal/state rules. FCC rules distinguish categories of calls and consent; do not infer authorization from a missed call alone.

## Event and outcome definitions

1. **Missed-call event:** provider-confirmed inbound call event delivered to the adapter.
2. **Callback request:** missed-call event with explicit REQUESTED permission and valid evidence.
3. **Human attempt:** staff member logs an attempt with actor ID and timestamp.
4. **Human connection:** staff member records a two-way conversation and a contact timestamp.
5. **Recovered lead:** human connection plus staff-confirmed prospective-customer intent and a non-empty evidence reference. AI output alone never qualifies.
6. **Conversion:** separate human-verified purchase/job outcome with a separate evidence reference. Never infer conversion from recovery.

Provider event IDs and callback attempt IDs are idempotency keys. Replayed events must not inflate counts.

## Prototype implementation

The source module is deliberately:
- in-memory only;
- deterministic except for caller-supplied timestamps;
- dependency-free;
- network-free;
- telemetry-free;
- limited to opaque contact tokens;
- explicit that it is not a production persistence or encryption layer.

It rejects common raw-contact/health/legal/financial fields. This is a guardrail, not a complete DLP system. It does not encrypt, authenticate users, isolate tenants, persist records, or enforce retention. Do not connect it to live callers.

## Production architecture gates

Before any live pilot:
1. Verify a specific PBX/phone-provider event interface, webhook authentication, delivery retries, ordering, outage behavior, and provider retention.
2. Use a separately reviewed encrypted contact vault; this ledger must receive only a random opaque token. Keep the token-to-number mapping outside logs, metrics, AI prompts, and exports.
3. Implement tenant isolation, role-based access, MFA, key management, encryption at rest/in transit, tamper-evident audit, backups, restore tests, retention/deletion workflows, incident response, and security review.
4. Use an append-only event log with durable transaction semantics, idempotency constraints, replay protection, clock-skew handling, and reconciliation against provider event exports.
5. Define callback service hours, maximum queue age, escalation owner, holiday handling, emergency disclaimers, and staff coverage. Never label an urgent issue safe based on AI.
6. Map every data processor and subcontractor. Do not send caller data to external AI. AI is not required for intake or metrics.
7. Obtain written customer authorization and legal/privacy review for the specific use case. Dental/health workflows require a separate HIPAA applicability and business-associate analysis; a BAA alone is not a certification or complete compliance program.
8. Verify all customer-facing disclosures and callback permission capture. Do not record calls by default.
9. Prove offline behavior with the actual telephony topology; local queueing cannot compensate for an event that was never delivered.
10. Establish a documented rollback and customer data export/return process before launch.

## Metrics

- ingested_missed_call_events: distinct missed-call events accepted by this prototype. Production reporting must separately reconcile them against authenticated provider events.
- callback_requests: events with REQUESTED permission and valid evidence.
- callback_attempted_leads: distinct callback requests with at least one staff attempt.
- human_connected_leads: distinct leads with a logged two-way human conversation.
- recovered_leads: distinct leads meeting the human-connection + qualified-intent + evidence rule.
- conversions: distinct recovered leads with a separately logged purchase/job evidence reference.
- callback_completion_rate: leads with a human connection / eligible callback requests. Also report pending, suppressed, and unknown counts; never hide them in the denominator.
- response_time: first human-connected timestamp minus provider event timestamp. Report median and P90 only for connected leads, alongside the unconnected backlog and its age; do not present this conditional metric as all-lead response performance.
- offline_reconciliation: provider-confirmed events matched to local records after recovery; report missing, duplicate, and delayed events separately.

Never use AI classification as a lead count. Never claim incremental revenue without a baseline and a defensible attribution method.

## Pilot proposal — not approved

- One trades office, one phone path, one queue, one human owner.
- Synthetic tests first; no live customer data until all production gates pass.
- Proposed observation window: 14 days after customer approval; not a commitment or validated duration.
- Baseline period and pilot period must use the same event definitions.
- Acceptance requires provider-event reconciliation, consent-state handling, idempotency, human outcome evidence, offline-path proof, restore proof, access-control tests, and zero unexplained event loss.
- Pricing remains hypothesis 0 until costs, willingness to pay, and delivery hours are tested. No revenue or recovery forecast.

## Known non-goals

No multi-office SaaS, autonomous qualification, AI voice agent, auto-dialer, SMS campaign, call recording, transcript storage, CRM sync, payment collection, legal/medical/financial advice, active phone-network scanning, or guaranteed lead recovery.

## Test command

From this directory:

~~~sh
node --test test/*.test.cjs
~~~
