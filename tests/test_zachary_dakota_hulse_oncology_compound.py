"""Zachary Dakota Hulse — oncology compound extension tests."""
import unittest

import zachary_dakota_hulse_pbpk_living_topology as pbpk
import zachary_dakota_hulse_oncology_compound as oncology


class OncologyCompoundTests(unittest.TestCase):
    def test_19_methotrexate_dose_sweep_monotonicity_linearity_and_mass(self):
        result = oncology.dose_response_sweep()
        points = result["points"]
        self.assertEqual([p["dose_mg"] for p in points], list(oncology.DOSE_SWEEP_MG))
        for p in points:
            self.assertLessEqual(abs(p["mass_balance_error_mg"]), 1e-7)
        for left, right in zip(points, points[1:]):
            self.assertGreater(right["Cmax_mg_L"], left["Cmax_mg_L"])
            self.assertGreater(right["AUC_mg_h_L"], left["AUC_mg_h_L"])
            self.assertGreater(
                right["tumor_metrics"]["AUC_mg_h_L"],
                left["tumor_metrics"]["AUC_mg_h_L"],
            )
        for item in result["linearity"]:
            self.assertAlmostEqual(item["plasma_AUC_per_dose_relative"], 1.0, places=6)
            self.assertAlmostEqual(item["tumor_AUC_per_dose_relative"], 1.0, places=6)
        self.assertIn("no saturation", result["saturation_test"])

    def test_20_pd_nadir_regrowth_mass_state_and_reproducibility(self):
        first = oncology.simulate_pd(10.0, duration_h=168.0, dt_h=0.02)
        second = oncology.simulate_pd(10.0, duration_h=168.0, dt_h=0.02)
        pd1, pd2 = first["pd"], second["pd"]
        self.assertEqual(pd1, pd2)
        self.assertLess(pd1["nadir_cm3"], pd1["initial_volume_cm3"])
        self.assertGreaterEqual(pd1["nadir_time_h"], 0.0)
        self.assertTrue(
            pd1["regrowth_time_h"] is None
            or pd1["regrowth_time_h"] > pd1["nadir_time_h"]
        )
        self.assertGreaterEqual(pd1["log10_reduction_from_initial_to_nadir"], 0.0)
        self.assertLessEqual(abs(first["pk"]["mass_balance_error_mg"]), 1e-7)
        self.assertFalse(pd1["clinical_efficacy_model"])

    def test_21_vincristine_context_route_and_mass_balance(self):
        result = oncology.simulate_vincristine()
        self.assertLessEqual(abs(result["mass_balance_error_mg"]), 1e-8)
        self.assertGreater(result["hepatic_biliary_eliminated_mg"], 0.0)
        self.assertGreater(result["renal_eliminated_mg"], 0.0)
        self.assertGreater(
            result["hepatic_biliary_eliminated_mg"],
            result["renal_eliminated_mg"],
        )
        low, high = result["reference_context"]["terminal_half_life_h"]
        self.assertGreaterEqual(result["terminal_half_life_h"], low)
        self.assertLessEqual(result["terminal_half_life_h"], high)
        self.assertIn("triphasic", result["model_limit"])
        self.assertEqual(result["dose_provenance"], "assumption")

    def test_22_combination_three_parent_ledger_xor_exact_tumor_recovery(self):
        ledger = pbpk.LivingTopologyLedger()
        result = oncology.combination_run(
            10.0, oncology.VINCRISTINE["default_model_input_mg"],
            duration_h=24.0, dt_h=0.1, ledger=ledger,
        )
        block_id = result["ledger_block_id"]
        block = ledger.blocks[block_id]
        original_payload = dict(block.payload)
        original_hash = block.state_hash
        self.assertEqual(len(block.parents), 3)
        self.assertEqual(len(set(block.parents)), 3)
        self.assertIn("methotrexate__tumor", original_payload)
        self.assertIn("vincristine__tumor", original_payload)
        for shard in ledger.SHARDS:
            ledger.delete_replica_for_test(block_id, shard)
        del ledger.shards["anchor_A"][block_id]["stripe"]
        ledger.delete_compartment_for_test(block_id, "tumor")
        self.assertTrue(ledger.recover_compartment_payload(block_id, "tumor"))
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertTrue(ledger.verify(block_id))
        self.assertLessEqual(abs(result["mass_balance_error_mg"]["methotrexate"]), 1e-7)
        self.assertLessEqual(abs(result["mass_balance_error_mg"]["vincristine"]), 1e-8)

    def test_23_sensitivity_tornado_ranking_is_deterministic(self):
        first = oncology.sensitivity_analysis()
        second = oncology.sensitivity_analysis()
        self.assertEqual(first, second)
        auc = first["tumor_AUC_ranking"]
        nadir = first["nadir_ranking"]
        self.assertEqual(
            auc,
            sorted(auc, key=lambda x: x["tumor_AUC_abs_relative_change"], reverse=True),
        )
        self.assertEqual(
            nadir,
            sorted(nadir, key=lambda x: x["nadir_abs_relative_change"], reverse=True),
        )
        self.assertEqual(auc[0]["parameter"], "tumor_perfusion_L_h")
        self.assertGreater(nadir[0]["nadir_abs_relative_change"], 0.0)

    def test_24_ptah_speech_reports_live_combination_state(self):
        result = oncology.combination_run(
            duration_h=24.0, dt_h=0.1
        )
        speech = oncology.ptah_speech(result)
        for phrase in (
            "Zachary Dakota Hulse", "methotrexate assumed input",
            "vincristine assumed IV model input", "plasma", "tumor",
            "Tumor-volume state", "nadir", "combination state",
            "not clinical efficacy", "not human prediction",
        ):
            self.assertIn(phrase, speech)
        self.assertIn("both compounds present", speech)
        self.assertIn("0.1000 mg", speech)


if __name__ == "__main__":
    unittest.main(verbosity=2)
