"""Guideline-gated teaching workflow metadata; not screening advice."""
from dataclasses import dataclass


# Coverage inventory only. A site being listed does not imply that routine
# population screening is recommended, available, or beneficial.
CANCER_SITE_CATALOG = {
    "breast": "mammography workflow example; eligibility/interval must be sourced",
    "cervix": "Pap/HPV workflow example; age/risk/interval must be sourced",
    "colorectal": "FIT/stool-test and endoscopy teaching pathways; guideline gated",
    "lung": "low-dose CT pathway; eligibility and smoking-risk criteria gated",
    "prostate": "shared-decision pathway; no automatic screening recommendation",
    "skin": "risk/symptom assessment teaching; routine population screening requires review",
    "liver": "high-risk surveillance pathway only when guideline criteria are supplied",
    "oral_head_neck": "symptom/risk assessment; routine screening evidence requires review",
    "ovarian": "no routine population screening workflow asserted; symptom/risk evaluation only",
    "pancreatic": "specialist/high-risk research pathway only; no general-population screening",
    "testicular": "symptom/clinical assessment teaching; no routine population screening asserted",
    "bladder": "symptom/risk evaluation; no routine population screening asserted",
    "thyroid": "symptom/incidental-finding evaluation; no routine population screening asserted",
    "gastric": "region/risk-specific pathways require local guideline review",
    "endometrial": "symptom/risk evaluation; no general-population screening asserted",
    "other_or_rare": "requires specialty-specific evidence and local governance review",
}


@dataclass(frozen=True)
class ScreeningWorkflow:
    cancer_site: str
    modality: str
    population_description: str
    guideline_name: str
    guideline_version: str
    jurisdiction: str
    clinician_approved: bool = False
    synthetic_case_only: bool = True


def validate_workflow(workflow: ScreeningWorkflow) -> None:
    if workflow.cancer_site not in CANCER_SITE_CATALOG:
        raise ValueError("cancer_site must be present in the coverage catalog")
    if not workflow.synthetic_case_only:
        raise ValueError("only synthetic training workflows are permitted")
    if not all((workflow.modality, workflow.population_description,
                workflow.guideline_name, workflow.guideline_version, workflow.jurisdiction)):
        raise ValueError("workflow requires modality, population, guideline, version and jurisdiction")
    if not workflow.clinician_approved:
        raise ValueError("workflow is blocked until clinician approval is recorded")
