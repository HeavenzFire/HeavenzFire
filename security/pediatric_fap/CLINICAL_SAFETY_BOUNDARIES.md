# Clinical-safety boundaries

**Purpose:** keep the software from presenting itself as a clinical service or substituting for qualified care.

## Hard boundaries
- No diagnosis, treatment recommendation, medication instruction, or autonomous clinical decision.
- No automated determination of medical urgency or clinical eligibility.
- Clinical review, if ever offered, must be performed by an appropriately qualified and accountable human under an approved governance model.
- A software result cannot delay emergency care, hospital treatment, or contact with a treating clinician.
- Missing, stale, conflicting, or unverified clinical evidence produces ABSTAIN.
- Guardian consent and authority must be verified for the specific permitted purpose; consent is not inferred from silence.
- A family must be told what the service can and cannot do in plain language.
- Clinical data is not required for software tests; use synthetic fixtures only.

## FAP and assistance separation
Hospital Financial Assistance Policy navigation is a financial-assistance process, not a clinical decision. No non-hospital support review advances until the applicable hospital FAP disposition is final and independently verified.

## Future validation gates
Clinical governance, safeguarding review, qualified human role definitions, emergency escalation wording, complaint handling, privacy review, and independent safety evaluation must be approved before any pilot.

Passing automated tests does not establish clinical safety or medical-device status.