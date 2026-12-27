# Clinical Training Emulation (CTE)

**Status: educational prototype; not a medical device, diagnostic system, treatment planner, or validated patient simulator.**

This package defines a deterministic, synthetic-case training domain for clinicians and educators. It supports anatomy/imaging case metadata, screening-workflow orchestration, pathology teaching records, an explicitly illustrative PBPK compartment calculation, structured assessment, and reversible synthetic body-state snapshots.

## Safety and scope
- Synthetic cases only. Do not enter patient identifiers, protected health information, real images, or live clinical records.
- Respectful clinical education only; no sexualized content or depiction.
- A workflow is a teaching scaffold, not a screening recommendation. Eligibility, intervals, contraindications, follow-up, and modality selection must be supplied and reviewed against current jurisdiction-specific clinical standards by qualified clinicians.
- The cancer-site catalog is a coverage checklist, **not** a claim that population screening exists or is recommended for every cancer.
- Mammography and cervical screening are represented as workflow examples. Other sites are explicitly marked as requiring guideline review or symptom/risk-based evaluation rather than routine population screening.
- PBPK output is a toy mass-balance exercise. It is not parameterized, calibrated, validated, or suitable for dose selection or clinical inference.
- Assessment scores only the configured training rubric; they do not certify competence or authorize independent practice.
- No network calls, telemetry, external services, or third-party dependencies are used.

## Run tests
```sh
python -m unittest discover -s clinical-training-emulation/tests -v
```

## Layout
- `clinical_emulation/models.py`: synthetic anatomy, imaging, pathology, workflow, assessment and state snapshot types.
- `clinical_emulation/pbpk.py`: non-clinical illustrative compartment arithmetic.
- `clinical_emulation/screening.py`: cancer-site coverage catalog and guideline-gated workflow validation.
- `tests/`: standard-library unit tests.
- `docs/CLINICAL_TRAINING_EMULATION.md`: scope, intended architecture, validation gates and roadmap.

## Before any real-world pilot
Require clinical governance, specialty review, representative data rights and de-identification review, image-quality validation, usability/human-factors testing, accessibility, cybersecurity/privacy assessment, simulator fidelity studies, benchmarked scoring validity, and regulatory review. A passing software test suite does not satisfy these requirements.
