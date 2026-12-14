# Species Continuity: Practice and Validation Roadmap

**Status:** Proposed implementation plan; no field pilot is authorized by this document.
**Applies to:** Species Continuity Foundation v0.1.
**Operating rule:** A compelling aim must be translated into voluntary, repeatable practice and independently reviewable evidence.

## 1. Aim

Strengthen the conditions that allow human communities and the living world to persist across disruption and generations.

This aim is a direction for research and service design, not a mandate over people, communities, animals, land, or infrastructure. Each participating community defines its own priorities and conditions for success.

## 2. Design principles

1. **Agency before optimization.** Participation, contribution, and publication are voluntary. A person or community may decline or withdraw without penalty.
2. **Pull, not compulsion.** Explain the practical value of a task and let people choose whether it matters to them. Do not use shame, urgency theater, coercive quotas, or manipulative engagement mechanics.
3. **Practice before claims.** Prefer small, repeatable exercises and working prototypes over grand claims about impact.
4. **Evidence before interpretation.** Preserve source, method, timestamp, coverage, uncertainty, and limitations. Separate observed facts from reports, estimates, and synthetic fixtures.
5. **Shared benefit.** Design with affected communities and accountable practitioners; do not assume that a centralized system knows what a community needs.
6. **Play and sustainability.** Make collaboration humane and intrinsically worthwhile. Protect rest, accessibility, and the right to stop.
7. **Life and ecological integrity first.** No continuity objective justifies coercion, surveillance, targeting, or avoidable harm.

## 3. The operating loop

Every work cycle follows this sequence:

1. **Choose one need.** State the problem in plain language and identify who has authority to define it.
2. **Define a bounded outcome.** Specify what will change, for whom, within what scope, and what is explicitly out of scope.
3. **Agree on evidence.** Name the source, measurement method, unit, time window, coverage, uncertainty, permission basis, and reviewer before collecting data.
4. **Build the smallest useful capability.** Keep it reversible, local-first where practical, and disabled by default until reviewed.
5. **Test against failure cases.** Include missing data, conflicting sources, withdrawal, permission changes, low coverage, and invalid inputs.
6. **Review with affected people.** Record dissent, limitations, corrections, and unresolved questions.
7. **Decide transparently.** Continue, revise, pause, or stop. A successful software test is not proof of social or ecological benefit.
8. **Publish only with authorization.** Respect consent, licensing, local governance, Indigenous data sovereignty, and sensitive-location protections.

## 4. Staged implementation

### Stage A — Contract quality

- Keep the v0.1 assessment schema stable while the draft PR is reviewed.
- Add domain-specific measurement guidance only after review by relevant practitioners.
- Define a common evidence note: source type, method, unit, time window, coverage, uncertainty, and limitations.
- Test that unknown or missing evidence remains unknown and cannot be converted into a safety claim.

**Exit gate:** independent review of the schema and measurement guidance; all contract tests pass.

### Stage B — Synthetic tabletop

- Create synthetic scenarios for service interruption, recovery, ecological stress, and knowledge continuity.
- Exercise the workflow with fictional organizations and generalized regions only.
- Test consent withdrawal, disputed observations, stale evidence, and publication denial.
- Record decision latency, unresolved questions, correction handling, and reviewer agreement as process measures—not as a population resilience score.

**Exit gate:** tabletop report documents scenario inputs, expected behavior, observed behavior, failures, and corrective actions.

### Stage C — Community co-design

- Invite a clearly identified community partner only through an accountable, non-coercive process.
- Let the partner define the question, scope, governance, and whether any data should be collected.
- Agree on purpose limitation, data stewardship, retention, correction, withdrawal, access, and publication terms before collection.
- Do not collect person-level, household, health, precise-location, or sensitive ecological data under the v0.1 contract.

**Exit gate:** written partner authorization, named data steward, privacy and threat review, and an approved data-management plan. Without these, remain in synthetic testing.

### Stage D — Limited field evaluation

This stage requires a separate proposal and explicit human approval. It is not authorized by the current PR.

- Use the least sensitive data sufficient for the partner-defined question.
- Pre-register the evaluation question, method, sampling limitations, and stopping conditions.
- Include an independent reviewer and a documented correction/withdrawal path.
- Report null results, missingness, uncertainty, and adverse effects.
- Do not automate resource allocation, dispatch, enforcement, or infrastructure control.

**Exit gate:** partner review and independent evaluation support a narrowly scoped continuation decision.

## 5. Measures of execution quality

Track operational process measures only when they have a defined owner and denominator:

- **Evidence completeness:** proportion of records with source, method, unit, time window, and coverage documented.
- **Unknown preservation:** number of cases where missing evidence remains explicitly unknown.
- **Correction handling:** time from a validated correction request to a recorded disposition.
- **Withdrawal handling:** time from a valid withdrawal request to access restriction and documented disposition, subject to agreed retention obligations.
- **Review coverage:** proportion of proposed public interpretations receiving the required human review.
- **Reproducibility:** proportion of test scenarios that another reviewer can reproduce from the recorded inputs and instructions.
- **Partner-defined usefulness:** qualitative assessment supplied voluntarily by the participating partner.

Do not combine these into a universal score, rank communities, or treat engagement as a proxy for wellbeing or impact.

## 6. Evidence and reporting template

For every experiment or pilot report, publish:

- Aim and partner-defined question.
- Scope, exclusions, and accountable owner.
- Data classification and permission basis.
- Source provenance and license.
- Method, units, sampling frame, coverage, and time window.
- Missingness and uncertainty.
- Expected behavior and observed results.
- Test environment and exact software revision.
- Limitations, dissent, corrections, and adverse findings.
- Decision: continue, revise, pause, or stop.
- Approval record for any publication.

Synthetic demonstrations must be visibly labeled synthetic in the interface and in exported artifacts.

## 7. Immediate next actions

1. Complete human review of PR #189; keep the module disabled until review and acceptance.
2. Ask domain practitioners to challenge the eight-domain taxonomy and identify omissions.
3. Draft measurement notes for one domain at a time, beginning only with a partner- or practitioner-defined question.
4. Build a synthetic tabletop harness before connecting any live source.
5. Keep every future adapter disabled until its data contract, provenance, permission, threat model, tests, and human owner are documented.

## 8. Non-goals

This roadmap does not create a prediction engine, survival score, crisis command center, population ranking, autonomous intervention system, or proof of real-world impact. It does not authorize collection or publication of real community data.

**Success means:** a small capability that people freely choose to use, that demonstrably works within its stated limits, and that leaves people and ecosystems with more agency—not less.

## 9. Synthetic tabletop engine increment

The branch now includes a deterministic, standard-library Python simulator at `tools/species_continuity_tabletop.py`, a synthetic eight-domain scenario, focused tests, and usage documentation in `TABLETOP-ENGINE.md`.

The engine replays explicitly authored per-domain shocks and recovery rates over 1–120 discrete steps. It emits a machine-readable timeline and domain-specific summaries. The illustrative 0–100 levels are not measured service levels and are not comparable across domains. No combined score, probability, forecast, or recommended action is produced.

The simulator rejects non-synthetic scenarios, unknown fields, missing or additional domains, invalid numeric inputs, and out-of-range shocks. The report states that its assumptions are not calibrated to real services or ecosystems. Passing automated tests verifies only the implemented replay and validation rules; it does not establish predictive validity or real-world impact.

**Acceptance gate:** both contract and tabletop unit suites must pass on the configured Ubuntu/Windows and Python matrix. A later tabletop exercise report must separately document scenario assumptions, expected behavior, actual output, reviewer findings, and limitations before any proposal for community co-design is considered.
