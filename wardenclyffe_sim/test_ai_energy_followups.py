import unittest
from wardenclyffe_sim.ai_energy_followups import measured_energy,quantization_frontier,route_request,sleep_wake_crossover,harvest_calibration
class EnergyFollowupTests(unittest.TestCase):
 def test_wall_energy_and_idle(self):
  x=measured_energy(watts=20,seconds=5,output_tokens=100,idle_watts=4); self.assertEqual((x["joules"],x["joules_per_token"],x["incremental_joules_over_idle"]),(100,1,80))
 def test_missing_meter_never_invents_joules(self):
  x=measured_energy(); self.assertFalse(x["measured"]); self.assertIsNone(x["joules_per_token"])
 def test_quantization_frontier_missing_energy_stays_null(self):
  x=quantization_frontier([{"model":"small","quant":"Q4","quality":.92},{"model":"large","quant":"Q8","quality":.95,"watts":10,"seconds":2,"tokens":20}]); self.assertIsNone(x[0]["joules_per_token"]); self.assertEqual(x[1]["joules_per_token"],1)
 def test_easy_request_uses_small_route(self): self.assertEqual(route_request(task_class="lookup",confidence=.9,small_model_quality=.7)["route"],"small")
 def test_failed_quality_gate_escalates(self):
  x=route_request(task_class="reasoning",confidence=.2,small_model_quality=.7); self.assertTrue(x["escalate"]); self.assertEqual(x["route"],"large")
 def test_sleep_wake_crossover(self): self.assertEqual(sleep_wake_crossover(wake_joules=20,idle_watts=10,sleep_watts=2)["break_even_seconds"],2.5)
 def test_sleep_power_bounds(self):
  with self.assertRaises(ValueError):sleep_wake_crossover(wake_joules=1,idle_watts=1,sleep_watts=2)
 def test_calibrated_harvest_power(self):
  x=harvest_calibration([{"source":"RF","volts":2,"amps":.01,"calibrated":True}]); self.assertEqual(x["total_net_dc_w"],.02); self.assertTrue(x["all_calibrated"])
 def test_uncalibrated_harvest_not_measurement(self):
  x=harvest_calibration([{"source":"PV","volts":2,"amps":.01}]); self.assertFalse(x["all_calibrated"]); self.assertIsNone(x["total_net_dc_w"]); self.assertIsNone(x["samples"][0]["net_dc_w"])
 def test_mixed_calibration_keeps_total_null(self):
  x=harvest_calibration([{"source":"RF","volts":2,"amps":.01,"calibrated":True},{"source":"PV","volts":3,"amps":.02,"calibrated":False}]); self.assertFalse(x["all_calibrated"]); self.assertIsNone(x["total_net_dc_w"]); self.assertIsNone(x["samples"][1]["net_dc_w"]); self.assertEqual(x["samples"][1]["calculated_dc_w"],.06)
 def test_negative_harvest_rejected(self):
  with self.assertRaises(ValueError):harvest_calibration([{"source":"TEG","volts":-1,"amps":1,"calibrated":True}])
if __name__=="__main__":unittest.main()
