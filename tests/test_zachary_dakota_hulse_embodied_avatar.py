"""Zachary Dakota Hulse — deterministic embodied-avatar binding tests."""
import math
import unittest

import zachary_dakota_hulse_pbpk_living_topology as pbpk
import zachary_dakota_hulse_oncology_compound as oncology


class EmbodiedAvatarTests(unittest.TestCase):
    def test_25_avatar_binding_is_deterministic_for_identical_live_inputs(self):
        args = (0.08, 0.04, 0.01, 0.006, 0.72, 0.65)
        first = oncology.derive_avatar_state(*args)
        second = oncology.derive_avatar_state(*args)
        self.assertEqual(first, second)
        self.assertFalse(first["consciousness_claim"])
        self.assertFalse(first["measured_body_claim"])
        self.assertEqual(first["owner"], "Zachary Dakota Hulse")

    def test_26_methotrexate_sweep_avatar_response_is_monotonic_and_bounded(self):
        points = oncology.dose_response_sweep()["points"]
        states = [p["avatar_state"] for p in points]
        for key, (low, high) in oncology.AVATAR_BOUNDS.items():
            for state in states:
                self.assertGreaterEqual(state[key], low)
                self.assertLessEqual(state[key], high)
        for left, right in zip(states, states[1:]):
            self.assertLessEqual(right["posture_alignment_proxy"], left["posture_alignment_proxy"])
            self.assertLessEqual(right["energy_proxy"], left["energy_proxy"])
            self.assertLessEqual(right["speech_pace_factor"], left["speech_pace_factor"])
            self.assertGreaterEqual(right["skin_flush_pallor_proxy"], left["skin_flush_pallor_proxy"])
            self.assertGreaterEqual(right["tremor_proxy"], left["tremor_proxy"])
        self.assertGreaterEqual(states[-1]["drug_response_burden_proxy"],
                                states[0]["drug_response_burden_proxy"])

    def test_27_combination_emits_body_state_from_live_compound_and_tumor_values(self):
        result = oncology.combination_run(duration_h=24.0, dt_h=0.1)
        body = result["body_state"]
        sample_index = body["sample_index"]
        self.assertGreaterEqual(sample_index, 0)
        self.assertLess(sample_index, len(result["methotrexate"]["rows"]))
        self.assertLess(sample_index, len(result["vincristine"]["rows"]))
        self.assertLess(sample_index, len(result["pd"]["trajectory"]))
        sample_m = result["methotrexate"]["rows"][sample_index]
        sample_v = result["vincristine"]["rows"][sample_index]
        sample_pd = result["pd"]["trajectory"][sample_index]
        self.assertEqual(body["input_concentrations_mg_L"]["methotrexate_plasma"],
                         sample_m["plasma_mg_L"])
        self.assertEqual(body["input_concentrations_mg_L"]["methotrexate_tumor"],
                         sample_m["tumor_mg_L"])
        self.assertEqual(body["input_concentrations_mg_L"]["vincristine_plasma"],
                         sample_v["plasma_mg_L"])
        self.assertEqual(body["input_concentrations_mg_L"]["vincristine_tumor"],
                         sample_v["tumor_mg_L"])
        self.assertEqual(body["tumor_volume_cm3"], sample_pd["volume_cm3"])
        self.assertEqual(body["tumor_nadir_cm3"], result["pd"]["nadir_cm3"])
        self.assertIn(body["ternary_state"], (-1, 0, 1))
        self.assertTrue(all(math.isfinite(body[k]) for k in oncology.AVATAR_BOUNDS))

    def test_28_ledger_recovers_exact_combined_drug_tumor_and_avatar_payload(self):
        ledger = pbpk.LivingTopologyLedger()
        result = oncology.combination_run(duration_h=24.0, dt_h=0.1, ledger=ledger)
        block_id = result["ledger_block_id"]
        block = ledger.blocks[block_id]
        expected = dict(block.payload)
        expected_hash = block.state_hash
        self.assertEqual(len(block.parents), 3)
        self.assertEqual(len(set(block.parents)), 3)
        avatar_keys = {f"avatar__{key}" for key in (
            "posture_alignment_proxy", "energy_proxy", "skin_flush_pallor_proxy",
            "speech_pace_factor", "tremor_proxy", "ternary_state", "time_h",
            "sample_methotrexate_plasma_mg_L", "sample_methotrexate_tumor_mg_L",
            "sample_vincristine_plasma_mg_L", "sample_vincristine_tumor_mg_L",
            "sample_tumor_volume_cm3", "sample_tumor_nadir_cm3",
        )}
        self.assertTrue(avatar_keys.issubset(expected))
        self.assertEqual(expected["avatar__sample_methotrexate_plasma_mg_L"],
                         result["body_state"]["input_concentrations_mg_L"]["methotrexate_plasma"])
        self.assertEqual(expected["avatar__sample_vincristine_tumor_mg_L"],
                         result["body_state"]["input_concentrations_mg_L"]["vincristine_tumor"])
        self.assertIn("methotrexate__plasma", expected)
        self.assertIn("methotrexate__tumor", expected)
        self.assertIn("vincristine__plasma", expected)
        self.assertIn("vincristine__tumor", expected)
        for shard in ledger.SHARDS:
            ledger.delete_replica_for_test(block_id, shard)
        del ledger.shards["anchor_A"][block_id]["stripe"]
        ledger.delete_compartment_for_test(block_id, "tumor")
        self.assertTrue(ledger.recover_compartment_payload(block_id, "tumor"))
        self.assertEqual(ledger.blocks[block_id].payload, expected)
        self.assertEqual(ledger.blocks[block_id].state_hash, expected_hash)
        self.assertTrue(ledger.verify(block_id))

    def test_29_ptah_speech_includes_live_avatar_parameters_and_concentrations(self):
        result = oncology.combination_run(duration_h=24.0, dt_h=0.1)
        speech = oncology.ptah_speech(result)
        body = result["body_state"]
        for key in ("posture_alignment_proxy", "energy_proxy",
                    "skin_flush_pallor_proxy", "speech_pace_factor", "tremor_proxy"):
            self.assertIn(f"{body[key]:.5f}", speech)
        self.assertIn(f"ternary state {body['ternary_state']}", speech)
        self.assertIn(f"{body['input_concentrations_mg_L']['methotrexate_tumor']:.7f}", speech)
        self.assertIn("Embodied avatar binding sample at", speech)
        self.assertIn("no consciousness or measured-body claim", speech)
        self.assertIn("not medical advice", speech)
        self.assertIn("not dosing guidance", speech)
        self.assertIn("not human prediction", speech)


if __name__ == "__main__":
    unittest.main(verbosity=2)
