# Sovereign AI pilot — 15-minute demo playbook

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire — Point, Texas  
**Status:** sales/demo material and repository walkthrough only. This is not a deployed client system.

## Truth controls — read before every demo

- $250 credited toward pilot
- No client data during assessment
- zero clients and zero revenue to date
- human approves anything that sends or changes a record

The offer is a proposed private-AI configuration on hardware the office owns: local models, access limited to the office network, zero telemetry, no per-seat cloud rent, human approval before any send or record change, retained logs, and a local workflow intended to continue if internet access drops. These are pilot acceptance requirements, not claims that a client deployment already exists. The current repository API is an initial service with both local Ollama and hosted-provider adapters. A local-only pilot must explicitly disable hosted adapters, verify network boundaries and egress, and pass an offline test before acceptance.

## Preparation (before the 15-minute clock)

- Open the repository pages for `UnifiedField/AgentHive/online/index.html`, `swarm16.mjs`, and `swarm16.test.mjs`.
- Open `UnifiedField/SophiaUnified/index.html`, `core.mjs`, and `core.test.mjs`.
- Keep the component-registry branch page available separately: [registry branch — not merged to main](https://github.com/HeavenzFire/HeavenzFire/tree/feat/unified-field-registry-online-20261220/UnifiedField/registry). Do not describe it as main evidence.
- Use only synthetic examples. Do not ask the prospect to upload, email, screen-share, or expose records.
- Do not run a live model call, connect to a client network, change a record, send a message, or enter credentials during this demo.

## Minute-by-minute script

### 00:00–01:00 — Start with their pain, not the product

Say: “Before I show anything, which repetitive office workflow do you most want off your staff’s plate — intake, document sorting, follow-up preparation, reconciliation, or something else?”

Let them name the workflow. Ask one follow-up: “Where does it stall, and what does a person have to check before it is safe to move forward?” Do not assume their answer or claim to know their process.

### 01:00–02:00 — Define the boundary

Say: “Today is a 15-minute proof walkthrough using synthetic examples and repository code. It is not your system, it will not touch your records, and it will not send anything. If there is a fit, the next step is a scoped assessment on one machine and one workflow.”

Confirm the chosen workflow can be described without seeing any client or employee records.

### 02:00–05:00 — Show the Swarm16 approval gate

Open `UnifiedField/AgentHive/online/index.html`, then the source `swarm16.mjs`.

Show:
1. The 16 named logical roles and their dependency order.
2. The explicit human approval step before dispatch.
3. The per-role ALLOW / ABSTAIN / DENY admission decisions.
4. The rule that unverified output stays review-required and cannot satisfy downstream dependencies.
5. The append-only in-memory hash-linked run ledger and tamper check.

Use the source and tests as the evidence, not a narrated claim that 16 independent models are running. This is a deterministic state machine for 16 logical roles; it is not 16 separate model instances and does not itself call worker models. The browser artifact is a repository demo, not a client deployment.

Evidence pointer: `UnifiedField/AgentHive/online/swarm16.mjs` and `swarm16.test.mjs` on main. Muse reported 12/12 tests passing for this merged artifact. Test count is source/test evidence, not proof of production behavior.

### 05:00–08:00 — Show the Frankenstein three-seat route

Open `UnifiedField/SophiaUnified/index.html`, then `UnifiedField/SophiaUnified/core.mjs`.

Show the route assigning distinct seats:
- author / task owner;
- independent verifier;
- adversarial reviewer.

Explain that disagreement is preserved rather than silently averaged away, and Zach retains owner-resolution authority. Show that the dispatch packet is dry-run-only, records `invokesAI: false`, `networkCalls: 0`, and `telemetry: false`. These are properties of this code path, not a whole-machine network audit.

Say: “The three-seat routing is implemented as a deterministic review and packet-building core. It does not prove the assigned seats are live model services, authenticate seat identity, or execute a client workflow.”

Evidence pointer: `UnifiedField/SophiaUnified/core.mjs` and `core.test.mjs` on main. Muse reported 16/16 tests passing for this merged artifact.

### 08:00–10:00 — Show registry honesty without hiding its status

Show the main-branch `UnifiedField/UNIFIED-FIELD-ONLINE.md` first. It distinguishes repository artifacts from local runtime claims and explicitly lists what is not connected or measured.

If useful, open the separate component-registry branch page. State plainly: “This registry prototype is on an unmerged feature branch, not main. It records 30 components with 5 measured-in-repository, 22 briefed-not-collected, and 3 local-only-unprobed. Muse independently reported 12/12 registry tests passing. It is a map of evidence status, not proof that 30 services are running.”

Do not say the registry is merged, deployed, live, or independently wired at runtime. If the branch page is unavailable, skip it rather than substitute a claim.

### 10:00–11:00 — Honest limits, in one breath

Say: “We have zero clients and zero revenue to date. This is not a deployed client system. The API repository is an initial foundation, not a production-certified service. The current API supports local Ollama and hosted providers; a private pilot would use a local-only configuration, close hosted routes, verify LAN-only access and outbound traffic, test with internet disconnected, and document the result. We will not claim savings until the workflow is measured.”

Do not imply compliance certification, perfect security, or a promised result. The existing Ethernet package documents a proposed infrastructure sequence; host state and default-deny egress have not been established by that package.

### 11:00–13:00 — Assessment scope and price

Say: “The first step is a $250 assessment, credited toward a pilot if we proceed. It covers one machine and one workflow, with a baseline, measured before/after comparison where measurement is possible, written findings, and a go/no-go recommendation. No client data during assessment.”

Explain that the drafted pilot range is $1,500–$2,500, subject to written scope and terms after assessment. Do not present the range as an approved final quote or promise a savings amount. No work begins until the written agreement and payment terms are accepted.

### 13:00–14:00 — Handle the real objections

**“Why not use a cloud AI service?”**  
Cloud can be convenient and capable. This offer is for offices that prefer local processing and control of their workflow. The local-only design avoids per-seat cloud rent, but local hardware has limits in model quality, speed, maintenance, and capacity. We will measure fit rather than pretend local wins every comparison.

**“How do you know it is secure?”**  
We do not claim that from a demo. The assessment uses no client data. A pilot must document the threat boundary, local account permissions, network access controls, updates, backups, log handling, and recovery. Independent security review may still be needed.

**“What will it cost?”**  
The assessment is $250 credited toward pilot. The pilot range is currently drafted at $1,500–$2,500. Hardware, scope changes, support, and any separately approved costs must be written down before commitment. No surprise spend.

**“What if it fails?”**  
The assessment can conclude no-go. The pilot has defined acceptance tests and a rollback plan before changes. If the workflow cannot meet the agreed measures, we stop and report the result; no outcome is promised.

**“What happens to our data?”**  
No client data during assessment. For a later pilot, data access, retention, deletion, backups, and permitted processing must be written into the agreement first. The local-only configuration must be verified before any approved data is introduced.

### 14:00–15:00 — Close with a concrete next step

Say: “If the workflow is a fit, the next step is the $250 assessment, credited toward the pilot. Would Tuesday at 10:00 a.m. or Wednesday at 2:00 p.m. be better for a short scope call?”

Offer two actual future slots only after checking Zach’s calendar and the prospect’s time zone. Do not invent availability, book anything, or send a follow-up from this packet. If neither works, ask them to suggest a time.

## Objection guardrails

- **Local versus cloud:** never imply the current API is local-only; it has hosted-provider adapters. Pilot configuration must disable them and prove the boundary.
- **Security:** never say “secure” as an absolute. State controls, evidence, residual risks, and what remains untested.
- **Cost:** distinguish the $250 assessment from the drafted $1,500–$2,500 pilot range. Written terms govern.
- **Failure:** a no-go is an acceptable assessment outcome. Define rollback before implementation.
- **Data:** no client data during assessment. Do not collect it “just to make the demo realistic.”

## Follow-up email template — draft only, do not send

**Subject:** Next step: one-workflow private AI assessment

Hi [Name],

Thank you for discussing [workflow] with me. Based on what you described, the next step would be a scoped assessment covering one machine and one workflow.

The assessment is $250 and is credited toward a pilot if we proceed. It includes a baseline, measured before/after comparison where feasible, written findings, and a go/no-go recommendation. No client data is used during the assessment. Any later work requires a written agreement and payment terms before it begins.

The pilot range currently drafted is $1,500–$2,500, subject to the assessment findings and an agreed written scope.

Would [option A] or [option B] work for a short scope discussion?

Regards,  
Zachary Dakota Hulse  
HeavenzFire — Point, Texas

---

**Operator rule:** No prospect contact, scheduling, sending, or client-network access is authorized by this document. Zach alone authorizes any contact or commitment.
