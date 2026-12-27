# Species Continuity Foundation v0.1

**Status:** Implemented contract and local validator prototype; synthetic fixtures only.  
**Branch:** `feat/species-continuity-foundation-v0.1`  
**Purpose:** Define an evidence-led, human-governed framework for strengthening the conditions that allow human communities and the living world to persist across disruptions and generations.

## 1. Working definition

Species continuity is not a prediction that humanity will survive, a single global score, or a command system. It is the sustained capacity to protect life-supporting conditions, preserve useful knowledge, recover essential services, and steward ecological systems without overriding the rights of people or communities.

This first increment defines a common assessment record for eight domains:

1. Safe water
2. Food systems
3. Energy access
4. Shelter and habitable environments
5. Health-service continuity
6. Communications and information access
7. Ecological integrity
8. Knowledge and cultural continuity

The domains are a planning taxonomy, not a claim that these indicators fully measure resilience or determine which communities deserve support.

## 2. v0.1 deliverable

This branch adds:
- A versioned JSON Schema for a single continuity assessment.
- A standard-library Python validator for the contract's critical invariants.
- A synthetic example that contains no real community or personal data.
- Unit tests for valid records and fail-closed handling of malformed, unsupported, or unsafe records.
- A CI workflow that runs the focused tests on Ubuntu and Windows.

No external data is ingested. No service is deployed. No resource is allocated. No intervention is recommended automatically.

## 3. Assessment model

Each assessment records:
- A stable, non-identifying assessment ID.
- A generalized geographic scope; v0.1 does not accept latitude/longitude, street addresses, household identifiers, or individual-level records.
- A declared assessment window.
- One or more domain observations, each with a metric name, value, unit, method, evidence reference, timestamp, and evidence status.
- A review state and a synthetic-data marker.

Values are observations, not universal thresholds. A value is interpretable only with its unit, method, coverage, context, and evidence reference. Missing data must remain missing; it must not be silently converted to zero or "safe."

## 4. Evidence and interpretation rules

- **Observed:** directly recorded under a stated method.
- **Reported:** supplied by an attributed source but not independently checked by this system.
- **Estimated:** derived using a documented method and assumptions.
- **Synthetic:** generated for tests or demonstrations; never evidence of real-world conditions.
- **Unknown:** evidence is unavailable or insufficient.

The validator checks structure and selected invariants. It does not verify the truth of an evidence reference, the competence of an observer, the representativeness of a sample, or the safety of a proposed intervention.

No composite "species survival score" is defined in v0.1. Do not rank real communities, infer causation, forecast collapse, or compare populations from these records.

## 5. Rights, privacy, and ecological safeguards

- Collect no personal data in v0.1. Do not place names, contact details, household records, health records, or direct identifiers in evidence references.
- Use only generalized geographic scopes. Do not publish exact locations of vulnerable people, endangered species, sensitive habitats, or critical infrastructure.
- Community-supplied information requires documented permission and a clear purpose before collection or publication. Public availability alone is not consent to repurpose personal data.
- Preserve source attribution and applicable license terms. Do not copy restricted datasets into this repository.
- Respect Indigenous data sovereignty, local governance, cultural restrictions, and the right to withdraw contributed material.
- Human review is required before any public interpretation or operational use.
- No autonomous dispatch, surveillance, enforcement, coercion, targeting, or control of people, animals, land, or infrastructure.

## 6. Integration boundaries

Potential future adapters may read approved, generalized assessments from:
- the Continuity Archive, for consent-governed knowledge preservation;
- the Abundance Engine, for separately reviewed synthetic or permissioned resource-allocation analysis;
- the public-interest resilience prototype, for attributed event and service-continuity context.

These are integration candidates only. This branch does not modify their code, grant them access to assessment data, or activate any adapter. Any future integration requires separate data contracts, license review, threat modeling, tests, and named human ownership.

## 7. Acceptance criteria

v0.1 is accepted as a contract prototype when:
1. The synthetic example passes the validator.
2. Unknown schema versions and unknown fields fail closed.
3. Missing domains remain explicit; the validator does not invent values.
4. Non-finite numeric values and invalid dates are rejected.
5. Exact coordinates, addresses, and person-level identifiers are rejected.
6. Evidence status and review status are constrained to documented values.
7. Withdrawn or pending permission cannot be represented as approved for publication.
8. Focused tests pass on the configured Ubuntu and Windows CI matrix.

Passing these checks is not a security audit, legal review, field validation, or approval for real-world deployment.

## 8. Next gates

1. Independent review of the domain taxonomy with community, public-health, ecological, and infrastructure practitioners.
2. Define domain-specific measurement guidance and uncertainty reporting without imposing universal thresholds.
3. Review data licensing, community permission, Indigenous data governance, retention, correction, and withdrawal procedures.
4. Add adapters only for named, permissioned sources with provenance and rate limits.
5. Conduct a tabletop exercise using synthetic scenarios before any field pilot.
6. Name accountable data stewards and operational owners before accepting real data.

**Operating principle:** preserve life, preserve agency, preserve evidence. No continuity objective overrides human dignity, ecological care, consent, or accountable governance.
