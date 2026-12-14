import math
import json
import sys
import tempfile
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from w35_accounting import EnergyLedger, AccountingError, integrate_active_power_wh, combined_standard_uncertainty, adjudicate
from w35_events import validate_event, append_event

class EnergyTests(unittest.TestCase):
    def test_constant_power_integral(self):
        self.assertAlmostEqual(integrate_active_power_wh([(0,100),(3600,100)]),100)
    def test_trapezoidal_integral(self):
        self.assertAlmostEqual(integrate_active_power_wh([(0,0),(3600,100)]),50)
    def test_nonmonotonic_time_rejected(self):
        with self.assertRaises(AccountingError): integrate_active_power_wh([(0,1),(1,2),(1,3)])
    def test_negative_power_rejected(self):
        with self.assertRaises(AccountingError): integrate_active_power_wh([(0,1),(1,-1)])
    def test_nan_rejected(self):
        with self.assertRaises(AccountingError): integrate_active_power_wh([(0,1),(1,math.nan)])
    def test_single_sample_rejected(self):
        with self.assertRaises(AccountingError): integrate_active_power_wh([(0,10)])
    def test_boolean_power_rejected(self):
        with self.assertRaises(AccountingError): integrate_active_power_wh([(0,True),(1,1)])
    def test_storage_depletion_is_input(self):
        self.assertEqual(EnergyLedger(electrical_out_wh=12,stored_energy_decrease_wh=15).net_wh,-3)
    def test_storage_increase_accounted(self):
        self.assertEqual(EnergyLedger(electrical_in_wh=10,electrical_out_wh=8,stored_energy_increase_wh=2).net_wh,0)
    def test_all_external_inputs_count(self):
        x=EnergyLedger(electrical_in_wh=1,thermal_in_wh=2,optical_in_wh=3,rf_in_wh=4,
          mechanical_in_wh=5,chemical_in_wh=6,other_in_wh=7,electrical_out_wh=28)
        self.assertEqual(x.net_wh,0)
    def test_negative_energy_rejected(self):
        with self.assertRaises(AccountingError): EnergyLedger(electrical_in_wh=-1).validate()
    def test_boolean_energy_rejected(self):
        with self.assertRaises(AccountingError): EnergyLedger(electrical_in_wh=True).validate()
    def test_incomplete_boundary_abstains(self):
        self.assertEqual(adjudicate(EnergyLedger(electrical_out_wh=100,boundary_complete=False),0.01)["status"],"ABSTAIN")
    def test_positive_requires_lower_bound_above_zero(self):
        d=adjudicate(EnergyLedger(electrical_in_wh=10,electrical_out_wh=11),0.2,2)
        self.assertEqual(d["status"],"POSITIVE_BALANCE_OBSERVED"); self.assertGreater(d["lower_wh"],0)
    def test_overlap_is_inconclusive(self):
        self.assertEqual(adjudicate(EnergyLedger(electrical_in_wh=10,electrical_out_wh=10.1),0.1,2)["status"],"INCONCLUSIVE")
    def test_negative_balance(self):
        self.assertEqual(adjudicate(EnergyLedger(electrical_in_wh=10,electrical_out_wh=9),0.1,2)["status"],"ENERGY_DEFICIT")
    def test_covariance_contribution(self):
        self.assertAlmostEqual(combined_standard_uncertainty([3,4],[1]),math.sqrt(27))
    def test_invalid_covariance_variance_rejected(self):
        with self.assertRaises(AccountingError): combined_standard_uncertainty([1],[-1])
    def test_nonfinite_covariance_rejected(self):
        with self.assertRaises(AccountingError): combined_standard_uncertainty([1],[math.nan])
    def test_zero_coverage_rejected(self):
        with self.assertRaises(AccountingError): adjudicate(EnergyLedger(),1,0)
    def test_boolean_uncertainty_rejected(self):
        with self.assertRaises(AccountingError): adjudicate(EnergyLedger(),True)
    def test_infinite_uncertainty_rejected(self):
        with self.assertRaises(AccountingError): adjudicate(EnergyLedger(),math.inf)

def sample_event():
    return {"schema":"heavenzfire.event.v1","event_id":"synthetic-001",
      "event_type":"experiment.adjudicated","timestamp_utc":"2026-12-14T22:00:00Z",
      "experiment_id":"W35-SYNTH-001","producer":{"worker":"W3-5"},
      "evidence":{"data_kind":"synthetic_reference"},
      "adjudication":{"status":"SYNTHETIC_TEST_ONLY"}}

class EventTests(unittest.TestCase):
    def test_valid_event(self): self.assertTrue(validate_event(sample_event()))
    def test_wrong_schema_rejected(self):
        e=sample_event(); e["schema"]="v0"
        with self.assertRaises(ValueError): validate_event(e)
    def test_missing_field_rejected(self):
        e=sample_event(); del e["experiment_id"]
        with self.assertRaises(ValueError): validate_event(e)
    def test_bad_timestamp_rejected(self):
        e=sample_event(); e["timestamp_utc"]="yesterday"
        with self.assertRaises(ValueError): validate_event(e)
    def test_non_utc_timestamp_rejected(self):
        e=sample_event(); e["timestamp_utc"]="2026-12-14T16:00:00-06:00"
        with self.assertRaises(ValueError): validate_event(e)
    def test_append_jsonl(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"events.jsonl"; append_event(p,sample_event())
            row=json.loads(p.read_text().strip())
            self.assertEqual(row["event_id"],"synthetic-001")

if __name__ == "__main__": unittest.main()
