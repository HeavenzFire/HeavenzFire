import unittest
from wardenclyffe_sim.meter_integrity_extensions import *
class SequenceGapDuplicateTests(unittest.TestCase):
 def test_contiguous(self): self.assertTrue(detect_sequence_anomalies([{"instrument_id":"a","sequence":1},{"instrument_id":"a","sequence":2}])["valid"])
 def test_gap(self): self.assertEqual(detect_sequence_anomalies([{"instrument_id":"a","sequence":1},{"instrument_id":"a","sequence":4}])["events"][0]["kind"],"gap")
 def test_duplicate(self): self.assertEqual(detect_sequence_anomalies([{"instrument_id":"a","sequence":2},{"instrument_id":"a","sequence":2}])["events"][0]["kind"],"duplicate")
 def test_out_of_order(self): self.assertEqual(detect_sequence_anomalies([{"instrument_id":"a","sequence":3},{"instrument_id":"a","sequence":2}])["events"][0]["kind"],"out_of_order")
class UncertaintyContractTests(unittest.TestCase):
 def test_propagates_power_uncertainty(self):
  r=validate_uncertainty_contract({"voltage_v":12,"current_a":2,"voltage_std_v":.1,"current_std_a":.02}); self.assertTrue(r["valid"]); self.assertAlmostEqual(r["power_w"],24); self.assertGreater(r["power_std_w"],0)
 def test_correlated_covariance(self): self.assertTrue(validate_uncertainty_contract({"voltage_v":12,"current_a":2,"voltage_std_v":.1,"current_std_a":.02,"correlation":.5})["valid"])
 def test_invalid_correlation(self): self.assertFalse(validate_uncertainty_contract({"voltage_v":1,"current_a":1,"voltage_std_v":1,"current_std_a":1,"correlation":1.1})["valid"])
 def test_missing_uncertainty(self): self.assertFalse(validate_uncertainty_contract({"voltage_v":1,"current_a":1})["valid"])
class MultiInstrumentAlignmentTests(unittest.TestCase):
 def rows(self,ms=2): return [{"instrument_id":"a","sync_group":"g","utc":"2026-12-27T00:00:00Z","offset_ms":0,"uncertainty_ms":1},{"instrument_id":"b","sync_group":"g","utc":f"2026-12-27T00:00:00.{ms:03d}+00:00","offset_ms":0,"uncertainty_ms":1}]
 def test_within_envelope(self): self.assertTrue(align_instrument_clocks(self.rows())["valid"])
 def test_outside_envelope(self): self.assertFalse(align_instrument_clocks(self.rows(100))["valid"])
 def test_naive_timestamp(self):
  r=self.rows(); r[0]["utc"]="2026-12-27T00:00:00"; self.assertFalse(align_instrument_clocks(r)["valid"])
class ImmutableLedgerTests(unittest.TestCase):
 def setUp(self): self.rows=[{"instrument_id":"a","sequence":1,"value":1.2},{"instrument_id":"a","sequence":2,"value":1.3}]; self.ledger=build_acquisition_ledger(self.rows)
 def test_valid_chain(self): self.assertTrue(verify_acquisition_ledger(self.rows,self.ledger)["valid"])
 def test_tamper(self): self.assertFalse(verify_acquisition_ledger([dict(self.rows[0],value=9),self.rows[1]],self.ledger)["valid"])
 def test_truncation(self): self.assertEqual(verify_acquisition_ledger(self.rows[:1],self.ledger)["reason"],"ledger_length_mismatch")
 def test_reorder(self): self.assertFalse(verify_acquisition_ledger(list(reversed(self.rows)),self.ledger)["valid"])
class MeasurementNullGuardTests(unittest.TestCase):
 def test_null_pass(self): self.assertTrue(enforce_measurement_nulls({"physical_measurements":None,"measured":False})["valid"])
 def test_nonnull_rejected(self): self.assertFalse(enforce_measurement_nulls({"physical_measurements":{"watts":1},"measured":False})["valid"])
