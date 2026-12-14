import copy
import unittest

from validate_contract import load_contract, validate_contract, validate_provenance


class ContractTests(unittest.TestCase):
    def setUp(self):
        self.contract = load_contract()

    def test_baseline_contract_passes(self):
        self.assertEqual(validate_contract(self.contract), [])

    def test_phi_must_be_prohibited(self):
        bad = copy.deepcopy(self.contract)
        bad["data_policy"]["allow_phi"] = True
        self.assertIn("PHI must be prohibited", validate_contract(bad))

    def test_network_must_default_deny(self):
        bad = copy.deepcopy(self.contract)
        bad["data_policy"]["network_default"] = "allow"
        self.assertIn("network access must default to deny", validate_contract(bad))

    def test_clinical_uses_are_prohibited(self):
        bad = copy.deepcopy(self.contract)
        bad["prohibited_uses"].remove("patient_specific_dosing")
        self.assertTrue(any("prohibited clinical uses" in e for e in validate_contract(bad)))

    def test_duplicate_modules_rejected(self):
        bad = copy.deepcopy(self.contract)
        bad["modules"].append(copy.deepcopy(bad["modules"][0]))
        self.assertTrue(any("module IDs must be unique" in e for e in validate_contract(bad)))

    def test_missing_units_rejected(self):
        bad = copy.deepcopy(self.contract)
        del bad["modules"][0]["states"][0]["unit"]
        self.assertTrue(any("needs name and unit" in e for e in validate_contract(bad)))

    def test_complete_provenance_passes(self):
        record = {"source_id":"doi:example", "source_version":"1", "license_or_permission":"CC-BY",
                  "sha256":"a"*64, "data_class":"literature_derived", "transformation_id":"none"}
        self.assertEqual(validate_provenance(record), [])

    def test_missing_provenance_fails_closed(self):
        self.assertGreater(len(validate_provenance({"data_class":"synthetic"})), 0)

    def test_bad_hash_rejected(self):
        record = {"source_id":"x", "source_version":"1", "license_or_permission":"ok",
                  "sha256":"not-a-hash", "data_class":"synthetic", "transformation_id":"none"}
        self.assertIn("sha256 must be 64 hexadecimal characters", validate_provenance(record))

    def test_unknown_data_class_rejected(self):
        record = {"source_id":"x", "source_version":"1", "license_or_permission":"ok",
                  "sha256":"a"*64, "data_class":"patient-data", "transformation_id":"none"}
        self.assertIn("unknown data_class", validate_provenance(record))


if __name__ == "__main__":
    unittest.main()
