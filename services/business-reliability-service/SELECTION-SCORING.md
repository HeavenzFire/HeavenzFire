# Service selection scorecard — 2026-12-20

Selected winner: **Website reliability & customer-journey recovery review**, narrowly scoped to public-page review and customer-provided, consented evidence. No unsolicited lead outreach or active testing without written authorization.

## Scoring model

This is a deterministic internal prioritization heuristic, not market research or measured conversion probability. Higher is better. Input dimensions use the following ordinal scales:

- Setup effort: 1–20 hours score, computed as `max(1, 20 - setupHours / 2)`; lower setup hours scores higher.
- Buyer clarity: 1–5.
- Sales-cycle speed: 1–5; higher means shorter expected path to a decision.
- Compliance risk: 1–5; higher means more risk and is inverted as `6 - risk`.
- Automatable at concurrency 1: 1–5.
- Price potential score: 1–5; separate from the dollar price hypothesis shown below.
- Existing asset leverage: 1–5.

Weighted score = `1.2 × setupScore + 5 × buyerClarity + 4 × salesCycle + 5 × (6 - complianceRisk) + 4 × automation + 3 × pricePotentialScore + 5 × existingAssets`.

| Rank | Candidate | Setup h | Buyer clarity | Sales speed | Compliance risk | Automation @1 | Price hypothesis (USD) | Price score | Existing assets | Score |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | Website reliability & customer-journey recovery | 14 | 5 | 4 | 2 | 4 | $199 pilot / $399 standard | 3 | 5 | **126.60** |
| 2 | Security evidence review | 18 | 4 | 3 | 4 | 3 | $750–$2,000 fixed-scope review | 4 | 4 | 99.20 |
| 3 | Registry/plugin distribution | 28 | 3 | 2 | 2 | 5 | $49–$149 local package/support; $300–$900 integration | 2 | 4 | 96.20 |
| 4 | PBPK reproducibility | 30 | 3 | 2 | 5 | 2 | $1,500–$3,000 evidence baseline | 5 | 4 | 77.00 |

All dollar amounts are unvalidated price hypotheses, not approved offers, market quotes or evidence of demand. Scores are internal estimates, not customer research. The price score is an ordinal assessment of possible value and does not mean the listed price has been validated.

## Evidence basis

- Website reliability: existing `services/reliability-monitor/` MVP, existing G4 security-evidence primitives, and browser platform code. Buyer and sales-cycle ratings are hypotheses based on a bounded small-business review offer, not customer interviews.
- Security evidence: G4 protection primitives and the security/provenance review docs exist; authorization and liability risk is higher for active testing.
- Registry/plugin: `UnifiedField/AIRegistryBus/` exists, but its package is private and has no verified release or paying distribution channel.
- PBPK: `services/pbpk-evidence-validation/` and internal pricing hypotheses exist; regulated/health-claim boundaries and specialist buyer trust make first sale more complex.

The ranking is reproducible by `src/scoring.cjs` and tested. Change weights only with an explicit versioned decision; do not present these scores as independent market validation.
