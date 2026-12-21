# Sovereign AI — one-machine assessment runbook

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire — Point, Texas  
**Status:** assessment procedure and report template; not evidence of a completed client assessment.

## Truth controls

- $250 credited toward pilot
- No client data during assessment
- zero clients and zero revenue to date
- human approves anything that sends or changes a record

## 1. Commercial and authorization gate

Before scheduling or performing work:

- [ ] Prospect has explicitly accepted the assessment scope and $250 fee.
- [ ] Written agreement identifies the parties, one machine, one workflow, assessment fee, credit treatment, deliverables, exclusions, confidentiality, data handling, cancellation, and liability terms.
- [ ] Payment terms are written and accepted before work begins.
- [ ] Payment receipt is confirmed through the approved receiving process before work begins.
- [ ] Pilot range is described as drafted at $1,500–$2,500, not a binding quote.
- [ ] Any pilot requires a separate written scope and payment terms.
- [ ] Zach has explicitly authorized any prospect contact or scheduling.

**Stop:** no written agreement, no accepted payment terms, no confirmed payment, unclear scope, or no explicit authorization.

## 2. Intake questions — no records requested

Ask the office to describe the workflow verbally. Do not request names, account numbers, documents, screenshots, exports, messages, or other client or employee records.

1. What is the single workflow to assess?
2. What event starts it, and what event means it is complete?
3. Which roles perform each step? Use job functions, not employee names.
4. How many handoffs usually occur in a normal case?
5. Which steps are repetitive, and which require professional judgment?
6. Where do delays, rework, duplicate entry, or missed follow-ups occur?
7. What is the current typical elapsed time and active staff time? How is that estimate produced?
8. What errors or exceptions are important to count?
9. Which system or machine would host the local workflow? Record only make/model and non-sensitive capacity details if volunteered.
10. What network zone must be allowed to reach the machine? Do not collect passwords, tokens, network secrets, or detailed client topology.
11. What must never be automated or sent without a human decision?
12. What would make the result a no-go?

Record estimates as estimates and identify who supplied them. Do not turn estimates into measured facts.

## 3. Workflow selection criteria

Choose exactly one workflow. It should:

- have a clear start and finish;
- be repetitive and bounded;
- have a human owner who can judge output quality;
- have observable timing and rework measures;
- be testable with synthetic examples;
- avoid irreversible actions during the assessment;
- have a safe manual fallback;
- not require access to client records to establish the baseline.

Reject or defer a workflow if it involves autonomous money movement, medical/legal determinations, unsupervised external messages, sensitive-record ingestion, unclear authority, or a failure mode without a safe fallback.

## 4. Assessment privacy and machine rules

**No client data during assessment.** Use synthetic records and invented examples only. No live client account, production database, inbox, document store, or client system access.

- [ ] Use a machine owned or explicitly controlled by the office.
- [ ] Record the assessment machine identity without collecting serials or personal identifiers unless essential and separately approved.
- [ ] Do not install software, change firewall rules, change network settings, create accounts, or enable remote access during assessment.
- [ ] Do not collect credentials, API keys, passwords, tokens, private keys, or full environment dumps.
- [ ] Do not enable hosted-provider adapters for a local-only pilot evaluation.
- [ ] Keep the demonstration and assessment assets free of external scripts, analytics, beacons, CDN dependencies, and telemetry.
- [ ] Record only aggregate workflow measures and non-sensitive technical measurements.
- [ ] Keep logs local, access-controlled, minimized, and retained only for the written period.
- [ ] If any real record or secret appears, stop, do not copy it, and follow the agreed incident procedure.

The existing HeavenzFire API source supports local Ollama and hosted-provider adapters. A future local-only configuration must explicitly disable hosted adapters and prove that boundary. “Zero telemetry” is an acceptance requirement to test, not a whole-host fact inferred from source review.

## 5. Baseline measurement

Measure a representative set of synthetic workflow cases, or use prospect-supplied aggregate timings only when the source and method are documented. Do not inspect real cases.

For each synthetic case, record:

- total elapsed time from defined start to finish;
- active human minutes;
- number of handoffs;
- number of manual touches;
- exceptions or rework events;
- output completeness against a written rubric;
- human review time;
- failure or fallback events.

Record sample size, timing method, machine state, model/version, and any environmental constraints. Do not extrapolate a small sample into annual savings or promised performance.

## 6. Proposed local-only pilot acceptance checks

These checks are not claimed as already passed. They must be run and recorded on the agreed machine before a pilot is accepted.

- [ ] Local model is installed and identified; model license and resource requirements are reviewed.
- [ ] Application binds only to the intended office-network interface; access from outside the approved network is denied.
- [ ] Hosted-provider routes and credentials are absent or disabled for the local-only configuration.
- [ ] Egress observation confirms no unapproved outbound connections during the test window.
- [ ] Telemetry endpoints, analytics, external scripts, and CDN assets are absent from the pilot path.
- [ ] Disconnecting internet access does not prevent the agreed local workflow from operating.
- [ ] Human approval is required before any message is sent or any record is changed.
- [ ] Deny, abstain, timeout, malformed input, model failure, and verifier disagreement all stop safely or return to manual handling.
- [ ] Logs show the required event history without storing unnecessary sensitive content.
- [ ] Backup, restore, and rollback are tested.
- [ ] Manual fallback is demonstrated.
- [ ] Performance and quality thresholds are agreed in writing before evaluation.

If any required privacy, approval, offline, or recovery check fails, the result is no-go until corrected and retested.

## 7. Before/after scorecard

| Measure | Baseline | Pilot result | Method / sample |
|---|---:|---:|---|
| Median elapsed time per case | [ ] | [ ] | [ ] |
| Median active human minutes | [ ] | [ ] | [ ] |
| Handoffs per case | [ ] | [ ] | [ ] |
| Manual touches per case | [ ] | [ ] | [ ] |
| Exceptions / rework per case | [ ] | [ ] | [ ] |
| Output rubric pass rate | [ ] | [ ] | [ ] |
| Human review time | [ ] | [ ] | [ ] |
| Safe fallback success | [ ] | [ ] | [ ] |
| Local inference latency | N/A or [ ] | [ ] | [ ] |
| Peak memory / CPU | [ ] | [ ] | [ ] |
| Offline workflow result | [ ] | [ ] | [ ] |
| Unapproved outbound connections | [ ] | [ ] | [ ] |

Do not report savings unless the measurement method supports the calculation. Separate observed measurements from estimates and operator impressions.

## 8. Written findings template

### Assessment record

- Prospect / organization: [only as authorized in agreement]
- Assessment date: [ ]
- Machine: [non-sensitive make/model and OS]
- Workflow: [ ]
- Scope version: [ ]
- Agreement and payment-terms reference: [do not include payment credentials]
- Assessor: Zachary Dakota Hulse, a.k.a. HeavenzFire

### Method

- Synthetic case count: [ ]
- Baseline method: [ ]
- Pilot/prototype method: [ ]
- Model and version: [ ]
- Network / egress test method: [ ]
- Human approval test method: [ ]
- Offline test method: [ ]

### Results

- Observed baseline: [ ]
- Observed test result: [ ]
- Differences: [ ]
- Exceptions and failures: [ ]
- Human review findings: [ ]
- Privacy and network findings: [ ]
- Recovery / rollback findings: [ ]

### Evidence classification

For each statement label it **MEASURED**, **REPORTED**, **INFERRED**, **UNKNOWN**, or **FAILED**. Attach the measurement method and artifact reference. Do not present a reported estimate as a measured result.

### Recommendation

- [ ] GO — all agreed acceptance criteria pass.
- [ ] CONDITIONAL — named remediations and retest required.
- [ ] NO-GO — criteria fail, risks are unresolved, or workflow fit is poor.

Reason: [ ]  
Required remediation: [ ]  
Owner and due date: [ ]  
Pilot scope recommendation: [ ]  
Draft pilot price range: $1,500–$2,500, subject to a separate written agreement.  
Client data handling for any later pilot: [separate written plan required]

## 9. Go/no-go decision

**GO only if:**
- workflow and success measures are bounded and agreed;
- the local-only boundary is demonstrated;
- no unapproved outbound traffic is observed;
- the workflow passes the offline test;
- human approval gates all sends and record changes;
- logs, backup, recovery, and manual fallback meet the agreed criteria;
- quality and performance meet thresholds set before the test;
- findings are written and independently reviewable;
- any pilot scope and payment terms are separately accepted in writing.

**NO-GO if:** the local model cannot meet the workflow, offline operation fails, egress cannot be controlled, access escapes the approved network, approval can be bypassed, logs are inadequate, recovery is untested, quality is below threshold, or scope requires data/authority not granted.

## 10. Final work-start gate

No assessment work begins until a written agreement and payment terms are accepted and payment is confirmed. No client data during assessment. No pilot work begins until a separate written scope, security/privacy plan, acceptance criteria, rollback plan, and payment terms are accepted.

**human approves anything that sends or changes a record.** No automation may bypass that approval.
