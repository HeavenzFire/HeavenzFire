import unittest

from clinical_emulation import (Assessment, BodyState, ImagingStudy, PathologyRecord,
                                ProcedureRubric, ScreeningWorkflow, StateSnapshot,
                                illustrative_compartment_step, validate_workflow)


class StateContinuityTests(unittest.TestCase):
    def test_capture_restore_round_trip(self):
        original = BodyState("SYN-CASE-01", anatomy={"region": "thorax"},
                             physiology={"simulated_pressure": 12.5}, revision=3)
        restored = StateSnapshot.capture(original).restore()
        self.assertEqual(restored, original)

    def test_tampered_snapshot_rejected(self):
        snap = StateSnapshot.capture(BodyState("SYN-CASE-02"))
        altered = StateSnapshot(dict(snap.payload, revision=99), snap.sha256)
        with self.assertRaisesRegex(ValueError, "integrity"):
            altered.restore()

    def test_real_case_rejected(self):
        with self.assertRaisesRegex(ValueError, "synthetic"):
            StateSnapshot.capture(BodyState("case", synthetic=False))


class ClinicalMetadataTests(unittest.TestCase):
    def test_imaging_requires_synthetic_asset(self):
        ImagingStudy("mammography", "breast", "SYN-IMG-01", "teaching case").validate()
        with self.assertRaises(ValueError):
            ImagingStudy("MRI", "brain", "patient-123", "unknown").validate()

    def test_pathology_requires_synthetic_record(self):
        PathologyRecord("SYN-PATH-01", "cervix", "teaching description", "example taxonomy").validate()
        with self.assertRaises(ValueError):
            PathologyRecord("real-id", "cervix", "x", "y").validate()

    def test_screening_requires_guideline_and_clinician_gate(self):
        workflow = ScreeningWorkflow("breast", "mammography", "synthetic teaching cohort",
                                     "local guideline", "2026.1", "jurisdiction")
        with self.assertRaisesRegex(ValueError, "clinician approval"):
            validate_workflow(workflow)
        approved = ScreeningWorkflow("cervix", "Pap/HPV", "synthetic teaching cohort",
                                     "local guideline", "2026.1", "jurisdiction", True)
        validate_workflow(approved)

    def test_catalog_does_not_imply_all_sites_screenable(self):
        from clinical_emulation.screening import CANCER_SITE_CATALOG
        self.assertIn("ovarian", CANCER_SITE_CATALOG)
        self.assertIn("no routine population screening", CANCER_SITE_CATALOG["ovarian"])

    def test_rubric_reports_critical_omissions(self):
        rubric = ProcedureRubric("screening encounter", ("identity", "consent", "safety"), ("consent", "safety"))
        result = rubric.score(["identity", "consent"])
        self.assertEqual(result.score_percent, 67)
        self.assertEqual(result.omitted_critical_steps, ("safety",))
        self.assertEqual(result.interpretation, "training-only; not credentialing")


class PBPKTests(unittest.TestCase):
    def test_mass_balance_step(self):
        self.assertEqual(illustrative_compartment_step(10, 3, 2, 0.5), 10.5)

    def test_negative_amount_rejected(self):
        with self.assertRaises(ValueError):
            illustrative_compartment_step(1, 0, 3, 1)


if __name__ == "__main__":
    unittest.main()
