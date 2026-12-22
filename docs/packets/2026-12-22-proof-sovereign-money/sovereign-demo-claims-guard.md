# Sovereign Demo — Claims Guard

**Applies to:** demonstrations, one-pagers, sales conversations, screenshots, pitch material, and public descriptions.  
**Default:** if the evidence is missing, use UNKNOWN / NOT VERIFIED, not an optimistic interpretation.

## Findings and approved replacements

| Claim to reject or qualify | Finding | Safe replacement wording |
|---|---|---|
| “Sixteen live AI workers/agents are running.” | Unsupported. The Swarm16 implementation is a deterministic state machine over logical role definitions. A dispatch record is not worker execution. | “The demo models sixteen logical roles in a deterministic state machine. It does not launch sixteen live LLM workers.” Source: [Swarm16 README](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/README.md). |
| “The Unified Field is fully sovereign / fully self-hosted today.” | Overstates current state. The Independence Layer record is architecture plus acceptance contract; implementation remains gated. The Christmas page says the local core is not connected. | “The architecture is designed for owner-controlled, local-first operation. The demo shown here is a separate static artifact; local-core integration and end-to-end sovereignty have not been demonstrated.” Source: [Independence Layer](https://github.com/HeavenzFire/HeavenzFire/blob/main/docs/independence-layer/README.md). |
| “Zero telemetry / zero egress is proven across the whole system.” | Not proven. The static demo is described as having no backend/telemetry/external calls, but that does not measure the self-hosted host or every adapter. The next-slices record explicitly says actual egress enforcement remains unmeasured. | “This static demo contains no backend or telemetry path in the inspected artifact. Whole-host and full-system egress behavior have not been independently measured.” Sources: [Swarm16 README](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/README.md), [next-slices queue](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/NEXT-SLICES.md). |
| “Cryptographically proves truth / identity / non-repudiation.” | Unsupported. A hash chain is tamper-evident within stored history, not a signature, trusted timestamp, or truth oracle. Operator-entered approval and attestor fields are not authenticated. | “The demo detects ordinary edits to its recorded hash-chained state. It does not authenticate human identity, provide trusted timestamps, or prove that recorded claims are true.” Source: [Swarm16 README](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/README.md). |
| “Secure / certified / production hardened.” | Unsupported. Unit tests cover only their tested code paths. No external security certification or complete production assessment is evidenced. | “Selected safeguards and test cases exist; production security, complete attack-surface coverage, and certification are not established.” Source: [Independence Layer](https://github.com/HeavenzFire/HeavenzFire/blob/main/docs/independence-layer/README.md). |
| “Customers, paying users, traction, or revenue are established.” | Unsupported by available evidence. The revenue verification record says $0 evidenced and no customer commitment/payment claimed. | “No verified paying customers, customer acceptance, or revenue are claimed in this evidence packet.” Source: [revenue verification](https://github.com/HeavenzFire/HeavenzFire/blob/main/workplans/umbrella/08-revenue-verification.md). |
| “Payment processing / checkout is live.” | False against inspected source. No merchant integration, payment session, charge, tax/invoicing/refund operations, or publication/outreach. | “The repository contains a quote-first catalog and a local quote-draft workflow. Merchant integration and payment execution are absent; checkout remains blocked pending owner approval.” Source: [pricing and checkout readiness](https://github.com/HeavenzFire/HeavenzFire/blob/main/programs/sovereign-ai-pilot/PRICING-AND-CHECKOUT-READINESS.md). |
| “A listed offer has a confirmed price.” | Unsupported. All catalog prices are null and approvals false; the $250 assessment and $1,500–$2,500 pilot range are unapproved planning context, not approved prices or offers. | “Pricing is quote-first and not yet approved. Any prior figures are planning discussion only and are not a customer quote.” Sources: [catalog](https://github.com/HeavenzFire/HeavenzFire/blob/main/programs/sovereign-ai-pilot/src/catalog.mjs), [revenue verification](https://github.com/HeavenzFire/HeavenzFire/blob/main/workplans/umbrella/08-revenue-verification.md). |
| “The product is deployed / available to the public.” | Unsupported. GitHub Pages is not enabled; the artifact is static and not a hosted client service. | “A static demo artifact is available in the repository. No public deployment or hosted service is claimed.” Source: [Swarm16 README](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/README.md). |
| “Lives saved / families served / impact delivered.” | No outcome evidence or measured impact is included. | “Protecting children and families is the mission. No lives-saved or families-served outcome is claimed.” Source: [Christmas proof page](https://github.com/HeavenzFire/HeavenzFire/blob/feat/unified-field-christmas-proof/UnifiedField/AgentHive/online/proof.html). |

## Demo checklist

Before each demonstration:

1. Label every screen as **DEMO / REPOSITORY ARTIFACT** unless a live environment has been directly measured.
2. Distinguish logical roles, dispatch records, and human-entered attestations from live model execution.
3. State whether the demo is static, local, or hosted; do not blur those states.
4. Show only test totals tied to a named commit and source record; label historical totals as historical.
5. Say “hash-chain integrity check,” not “proof of truth” or “identity verification.”
6. Do not state zero-egress, security, privacy, or sovereignty as a system-wide guarantee without current independent measurements.
7. Do not imply users, clients, sales, revenue, readiness, or impact without records.
8. Do not show an unapproved price as an offer or checkout amount.
9. Do not use the words “certified,” “production-ready,” “fully autonomous,” or “fully sovereign” unless a separate evidence packet supports the exact claim.

## Release gate

A claim may be upgraded only with a source artifact, exact commit/environment, reproducible method, independent review, and explicit limitation. If any element is missing, retain the safe replacement above.
