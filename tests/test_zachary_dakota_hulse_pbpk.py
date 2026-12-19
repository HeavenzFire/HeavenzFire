"""Tests for Zachary Dakota Hulse's unified PBPK/Living Topology engine.

Run from the HeavenzFire/HeavenzFire repository root:
    python -m unittest discover -s tests -p 'test_zachary_dakota_hulse_pbpk.py' -v

Printed empirical values are outputs of the deterministic model, not human measurements.
"""
from __future__ import annotations

import ast
import inspect
import sys
import unittest

import zachary_dakota_hulse_pbpk_living_topology as engine


class ZacharyDakotaHulsePBPKTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reference = engine.emulate(100.0)

    def test_01_mass_balance_includes_both_elimination_routes(self):
        result = self.reference
        error = abs(result["mass_balance_error_mg"])
        print(
            "\nEMPIRICAL MODEL OUTPUT — MASS BALANCE"
            f"\nerror_mg={error:.12g}"
            f"\nremaining_mg={result['remaining_mass_mg']:.9f}"
            f"\nhepatic_eliminated_mg={result['hepatic_eliminated_mg']:.9f}"
            f"\nrenal_eliminated_mg={result['renal_eliminated_mg']:.9f}"
            f"\nSPEC: absolute error <= {engine.MASS_BALANCE_TOLERANCE_MG:g} mg"
        )
        self.assertLessEqual(error, engine.MASS_BALANCE_TOLERANCE_MG)

    def test_02_caffeine_100mg_reference_context(self):
        result = self.reference
        half_life = result["terminal_half_life_h"]
        print(
            "\nEMPIRICAL MODEL OUTPUT — CAFFEINE 100 mg"
            f"\nCmax_mg_L={result['Cmax_mg_L']:.7f}"
            f"\nTmax_h={result['Tmax_h']:.5f}"
            f"\nterminal_half_life_h={half_life!r}"
            f"\nAUC_mg_h_L={result['AUC_mg_h_L']:.7f}"
            "\nSPEC — broad contextual checks, not clinical limits:"
            f"\nCmax_mg_L={engine.REFERENCE_CMAX_100MG_MG_L}"
            f"\nTmax_h={engine.REFERENCE_TMAX_H}"
            "\nterminal half-life target: nominally 5 h, acceptance 4–6 h"
            "\nCAVEAT: caffeine half-life near 5 h does not validate every compartment."
        )
        self.assertIsNotNone(half_life)
        self.assertGreaterEqual(half_life, 4.0)
        self.assertLessEqual(half_life, 6.0)
        self.assertGreaterEqual(result["Tmax_h"], engine.REFERENCE_TMAX_H[0])
        self.assertLessEqual(result["Tmax_h"], engine.REFERENCE_TMAX_H[1])
        self.assertGreaterEqual(
            result["Cmax_mg_L"], engine.REFERENCE_CMAX_100MG_MG_L[0]
        )
        self.assertLessEqual(
            result["Cmax_mg_L"], engine.REFERENCE_CMAX_100MG_MG_L[1]
        )

    def test_03_three_parent_ledger_recovers_deleted_block_and_payload(self):
        ledger = engine.LivingTopologyLedger()
        result = engine.emulate(100.0, duration_h=0.02, dt_h=0.01, ledger=ledger)
        block_id = result["block_ids"][-1]
        original = ledger.blocks[block_id]
        original_hash = original.state_hash
        original_payload = dict(original.payload)

        self.assertEqual(len(original.parents), 3)
        self.assertEqual(len(set(original.parents)), 3)

        ledger.delete_parent_for_test(block_id)
        self.assertTrue(ledger.recover_deleted_parent(block_id))
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertTrue(ledger.verify(block_id))

        ledger.delete_compartment_for_test(block_id, "brain")
        self.assertTrue(ledger.recover_compartment_payload(block_id, "brain"))
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertTrue(ledger.verify(block_id))

        print(
            "\nEMPIRICAL MODEL OUTPUT — LIVING TOPOLOGY RECOVERY"
            "\nparents=3"
            "\nparent_block_recovered=True"
            "\ncompartment_payload_recovered=True"
            f"\nexact_state_hash={original_hash}"
            "\nstate_equality=True"
        )

    def test_04_xor_parity_recovers_one_erased_shard_stripe(self):
        ledger = engine.LivingTopologyLedger()
        result = engine.emulate(100.0, duration_h=0.01, dt_h=0.01, ledger=ledger)
        block_id = result["block_ids"][-1]
        original_hash = ledger.blocks[block_id].state_hash
        original_payload = dict(ledger.blocks[block_id].payload)

        # Remove every full replica to force the erasure-coded path.
        for shard_name in ledger.SHARDS:
            del ledger.blocks[block_id].replicas[shard_name]
            del ledger.shards[shard_name][block_id]["replica"]

        # Erase one of the three stripes. The other two plus parity must restore it.
        del ledger.shards["anchor_A"][block_id]["stripe"]
        ledger.delete_compartment_for_test(block_id, "liver")

        self.assertTrue(ledger.recover_compartment_payload(block_id, "liver"))
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertTrue(ledger.verify(block_id))

        print(
            "\nEMPIRICAL MODEL OUTPUT — XOR ERASURE RECOVERY"
            "\nfull_replicas_available=0"
            "\nerased_stripes=1"
            "\nrecovered_from_two_stripes_plus_parity=True"
            f"\nexact_state_hash={original_hash}"
        )

    def test_05_dose_changes_metrics_and_live_ptah_speech(self):
        low = engine.emulate(50.0)
        high = engine.emulate(200.0)
        low_speech = engine.ptah_speech(low)
        high_speech = engine.ptah_speech(high)
        self.assertGreater(high["Cmax_mg_L"], low["Cmax_mg_L"])
        self.assertGreater(high["AUC_mg_h_L"], low["AUC_mg_h_L"])
        self.assertNotEqual(low_speech, high_speech)
        self.assertIn("50.000 mg", low_speech)
        self.assertIn("200.000 mg", high_speech)
        print(
            "\nEMPIRICAL MODEL OUTPUT — DOSE SENSITIVITY"
            f"\n50mg_Cmax={low['Cmax_mg_L']:.7f}"
            f"\n200mg_Cmax={high['Cmax_mg_L']:.7f}"
            f"\n50mg_AUC={low['AUC_mg_h_L']:.7f}"
            f"\n200mg_AUC={high['AUC_mg_h_L']:.7f}"
            f"\nPTAH_speech_changed={low_speech != high_speech}"
        )

    def test_06_static_source_audit_has_no_network_or_telemetry_imports_calls(self):
        sources = (
            inspect.getsource(engine),
            inspect.getsource(sys.modules[__name__]),
        )
        # Assemble forbidden names from fragments to avoid raw-source self-matches.
        forbidden_imports = {
            "".join(("re", "quests")),
            "".join(("ur", "llib")),
            "".join(("http", "x")),
            "".join(("sock", "et")),
            "".join(("opentele", "metry")),
        }
        forbidden_calls = {
            "".join(("url", "open")),
            "".join(("con", "nect")),
            "".join(("re", "quest")),
            "".join(("sen", "d")),
            "".join(("po", "st")),
        }
        found_imports = set()
        found_calls = set()
        for source in sources:
            tree = ast.parse(source)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    found_imports.update(
                        alias.name.split(".")[0] for alias in node.names
                    )
                elif isinstance(node, ast.ImportFrom) and node.module:
                    found_imports.add(node.module.split(".")[0])
                elif isinstance(node, ast.Call):
                    if isinstance(node.func, ast.Name):
                        found_calls.add(node.func.id)
                    elif isinstance(node.func, ast.Attribute):
                        found_calls.add(node.func.attr)
        import_hits = found_imports & forbidden_imports
        call_hits = found_calls & forbidden_calls
        print(
            "\nEMPIRICAL STATIC SOURCE AUDIT"
            f"\nforbidden_imports={sorted(import_hits)}"
            f"\nforbidden_calls={sorted(call_hits)}"
            "\nSPEC: no network/telemetry imports or network-like calls."
        )
        self.assertFalse(import_hits)
        self.assertFalse(call_hits)

    def test_07_owner_override_and_owner_controlled_kill_switch(self):
        control = engine.OwnerControl()
        gate = control.evidence_gate("reference_check", False)
        self.assertEqual(gate["evidence_status"], "0")
        self.assertEqual(gate["action"], "LABEL_WARN_LOG_ONLY")
        self.assertTrue(control.owner_override("continue evidence collection"))
        self.assertFalse(control.set_kill_switch("not-the-owner", True))
        self.assertFalse(control.kill_switch_enabled)
        self.assertTrue(control.set_kill_switch(engine.OWNER, True))
        self.assertTrue(control.kill_switch_enabled)
        self.assertTrue(control.set_kill_switch(engine.OWNER, False))
        self.assertFalse(control.kill_switch_enabled)



    def test_08_theophylline_200mg_reference_context(self):
        result = engine.multi_emulate(
            {"theophylline": 200.0}, interaction_enabled=False
        )["compounds"]["theophylline"]
        context = result["reference_context"]
        print(
            "\\nEMPIRICAL MODEL OUTPUT — THEOPHYLLINE 200 mg (MODEL ONLY)"
            f"\\nCmax_mg_L={result['Cmax_mg_L']:.7f}"
            f"\\nTmax_h={result['Tmax_h']:.5f}"
            f"\\nterminal_half_life_h={result['terminal_half_life_h']!r}"
            f"\\nAUC_mg_h_L={result['AUC_mg_h_L']:.7f}"
            f"\\ncontext_Cmax_mg_L={context['Cmax_mg_L']}"
            f"\\ncontext_Tmax_h={context['Tmax_h']}"
            f"\\ncontext_half_life_h={context['terminal_half_life_h']}"
            "\\ncontext ranges are literature-context orientation, not clinical limits."
        )
        self.assertGreaterEqual(result["Cmax_mg_L"], context["Cmax_mg_L"][0])
        self.assertLessEqual(result["Cmax_mg_L"], context["Cmax_mg_L"][1])
        self.assertGreaterEqual(result["Tmax_h"], context["Tmax_h"][0])
        self.assertLessEqual(result["Tmax_h"], context["Tmax_h"][1])
        self.assertGreaterEqual(
            result["terminal_half_life_h"], context["terminal_half_life_h"][0]
        )
        self.assertLessEqual(
            result["terminal_half_life_h"], context["terminal_half_life_h"][1]
        )

    def test_09_combined_mass_balance_is_separate_per_compound(self):
        result = engine.multi_emulate({"caffeine": 100.0, "theophylline": 200.0})
        print("\\nEMPIRICAL MODEL OUTPUT — COMBINED MASS BALANCE")
        for name, compound in result["compounds"].items():
            error = abs(compound["mass_balance_error_mg"])
            print(f"{name}: mass_error_mg={error:.12g}")
            self.assertLessEqual(error, engine.MASS_BALANCE_TOLERANCE_MG)

    def test_10_competitive_cyp1a2_interaction_changes_auc_and_half_life(self):
        doses = {"caffeine": 100.0, "theophylline": 200.0}
        off = engine.multi_emulate(doses, interaction_enabled=False)["compounds"]
        on = engine.multi_emulate(doses, interaction_enabled=True)["compounds"]
        for name in doses:
            print(
                f"\\n{name}: OFF AUC={off[name]['AUC_mg_h_L']:.7f}, "
                f"ON AUC={on[name]['AUC_mg_h_L']:.7f}; "
                f"OFF half-life={off[name]['terminal_half_life_h']:.7f} h, "
                f"ON half-life={on[name]['terminal_half_life_h']:.7f} h"
            )
            self.assertGreater(on[name]["AUC_mg_h_L"], off[name]["AUC_mg_h_L"])
            self.assertGreater(
                on[name]["terminal_half_life_h"],
                off[name]["terminal_half_life_h"],
            )

    def test_11_two_compound_ledger_recovers_exact_combined_state(self):
        ledger = engine.LivingTopologyLedger()
        result = engine.multi_emulate(
            {"caffeine": 100.0, "theophylline": 200.0},
            duration_h=0.02, dt_h=0.01, ledger=ledger,
        )
        block_id = result["block_ids"][-1]
        original = ledger.blocks[block_id]
        original_payload = dict(original.payload)
        original_hash = original.state_hash
        self.assertEqual(len(original.parents), 3)
        self.assertEqual(len(set(original.parents)), 3)
        self.assertTrue(any(key.startswith("caffeine__") for key in original_payload))
        self.assertTrue(any(key.startswith("theophylline__") for key in original_payload))
        ledger.delete_parent_for_test(block_id)
        self.assertTrue(ledger.recover_deleted_parent(block_id))
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertTrue(ledger.verify(block_id))
        print(
            "\\nEMPIRICAL MODEL OUTPUT — TWO-COMPOUND LEDGER"
            "\\nparents=3"
            "\\ncompounds=2"
            "\\nexact_payload_recovery=True"
            f"\\nexact_state_hash={original_hash}"
        )

    def test_12_ptah_speech_tracks_both_compounds_and_interaction(self):
        doses = {"caffeine": 100.0, "theophylline": 200.0}
        off = engine.multi_emulate(doses, interaction_enabled=False)
        on = engine.multi_emulate(doses, interaction_enabled=True)
        speech_off = engine.multi_ptah_speech(off, index=120)
        speech_on = engine.multi_ptah_speech(on, index=120)
        self.assertNotEqual(speech_off, speech_on)
        for name in doses:
            self.assertIn(name, speech_on)
        for field in ("plasma", "liver", "brain", "hepatic CYP1A2 rate", "renal rate"):
            self.assertIn(field, speech_on)
        self.assertIn("interaction ON", speech_on)
        print(
            "\\nEMPIRICAL MODEL OUTPUT — PTAH TWO-COMPOUND STATE"
            f"\\ninteraction_speech_changed={speech_off != speech_on}"
            f"\\nPTAH={speech_on}"
        )


    def test_13_methotrexate_10mg_reference_context(self):
        result = engine.multi_emulate(
            {"methotrexate": 10.0}, interaction_enabled=False
        )["compounds"]["methotrexate"]
        context = result["reference_context"]
        print(
            "\\nMODEL CONTEXT — METHOTREXATE 10 mg ASSUMED INPUT"
            f"\\nCmax_mg_L={result['Cmax_mg_L']:.7f}"
            f"\\nTmax_h={result['Tmax_h']:.5f}"
            f"\\nterminal_half_life_h={result['terminal_half_life_h']!r}"
            f"\\ncontext={context!r}"
            "\\nDose is a model assumption, not dosing guidance."
        )
        self.assertGreaterEqual(result["Cmax_mg_L"], context["Cmax_mg_L"][0])
        self.assertLessEqual(result["Cmax_mg_L"], context["Cmax_mg_L"][1])
        self.assertGreaterEqual(result["Tmax_h"], context["Tmax_h"][0])
        self.assertLessEqual(result["Tmax_h"], context["Tmax_h"][1])
        self.assertIsNotNone(result["terminal_half_life_h"])
        self.assertGreaterEqual(
            result["terminal_half_life_h"], context["terminal_half_life_h"][0]
        )
        self.assertLessEqual(
            result["terminal_half_life_h"], context["terminal_half_life_h"][1]
        )
        self.assertEqual(result["parameter_provenance"]["dose"], "assumption")
        self.assertEqual(
            result["parameter_provenance"]["reference_context"], "literature-context"
        )

    def test_14_methotrexate_tumor_enabled_mass_balance(self):
        result = engine.multi_emulate(
            {"methotrexate": 10.0}, tumor_enabled=True
        )
        compound = result["compounds"]["methotrexate"]
        self.assertIn("tumor_metrics", compound)
        self.assertGreaterEqual(compound["tumor_metrics"]["time_above_threshold_h"], 0.0)
        self.assertGreater(compound["remaining_mass_mg"], 0.0)
        self.assertGreater(compound["renal_eliminated_mg"], 0.0)
        self.assertGreater(compound["hepatic_eliminated_mg"], 0.0)
        self.assertGreater(compound["renal_eliminated_mg"], compound["hepatic_eliminated_mg"])
        self.assertLessEqual(
            abs(compound["mass_balance_error_mg"]),
            engine.MASS_BALANCE_TOLERANCE_MG,
        )
        print(
            "\\nMODEL MASS BALANCE — METHOTREXATE WITH TUMOR"
            f"\\nremaining_mg={compound['remaining_mass_mg']:.9f}"
            f"\\nunabsorbed_mg={compound['unabsorbed_mass_mg']:.9f}"
            f"\\nhepatic_mg={compound['hepatic_eliminated_mg']:.9f}"
            f"\\nrenal_mg={compound['renal_eliminated_mg']:.9f}"
            f"\\nerror_mg={compound['mass_balance_error_mg']:.12g}"
        )

    def test_15_tumor_auc_ratio_finite_and_tumor_auc_dose_responsive(self):
        low = engine.multi_emulate(
            {"methotrexate": 5.0}, tumor_enabled=True
        )["compounds"]["methotrexate"]["tumor_metrics"]
        high = engine.multi_emulate(
            {"methotrexate": 10.0}, tumor_enabled=True
        )["compounds"]["methotrexate"]["tumor_metrics"]
        self.assertTrue(engine.math.isfinite(low["tumor_to_plasma_AUC_ratio"]))
        self.assertTrue(engine.math.isfinite(high["tumor_to_plasma_AUC_ratio"]))
        self.assertGreater(low["tumor_to_plasma_AUC_ratio"], 0.0)
        self.assertGreater(high["tumor_to_plasma_AUC_ratio"], 0.0)
        # In this linear exchange model the ratio is scale-invariant; absolute
        # tumor AUC, not the ratio, is expected to respond to a scalar dose change.
        self.assertGreater(high["AUC_mg_h_L"], low["AUC_mg_h_L"])
        self.assertGreater(high["Cmax_mg_L"], low["Cmax_mg_L"])

    def test_16_tumor_ledger_three_parents_and_xor_exact_recovery(self):
        ledger = engine.LivingTopologyLedger()
        result = engine.multi_emulate(
            {"methotrexate": 10.0}, duration_h=0.02, dt_h=0.01,
            ledger=ledger, tumor_enabled=True,
        )
        block_id = result["block_ids"][-1]
        block = ledger.blocks[block_id]
        original_payload = dict(block.payload)
        original_hash = block.state_hash
        self.assertEqual(len(block.parents), 3)
        self.assertEqual(len(set(block.parents)), 3)
        self.assertIn("methotrexate__tumor", original_payload)
        for shard_name in ledger.SHARDS:
            ledger.delete_replica_for_test(block_id, shard_name)
        del ledger.shards["anchor_A"][block_id]["stripe"]
        ledger.delete_compartment_for_test(block_id, "brain")
        self.assertTrue(ledger.recover_compartment_payload(block_id, "brain"))
        self.assertEqual(ledger.blocks[block_id].payload, original_payload)
        self.assertEqual(ledger.blocks[block_id].state_hash, original_hash)
        self.assertTrue(ledger.verify(block_id))
        print(
            "\\nMODEL LEDGER — TUMOR PAYLOAD XOR RECOVERY"
            "\\nparents=3"
            "\\nfull_replicas=0"
            "\\nerased_stripes=1"
            "\\nexact_tumor_payload_recovery=True"
            f"\\nstate_hash={original_hash}"
        )

    def test_17_ptah_speech_reports_methotrexate_tumor_and_rates(self):
        result = engine.multi_emulate(
            {"methotrexate": 10.0}, tumor_enabled=True
        )
        speech = engine.multi_ptah_speech(result, index=150)
        for term in (
            "methotrexate", "plasma", "liver", "kidney", "brain", "tumor",
            "hepatic rate", "renal rate", "tumor Cmax", "tumor AUC",
            "tumor-to-plasma AUC ratio", "time above assumed threshold",
        ):
            self.assertIn(term, speech)
        self.assertTrue(any(trend in speech for trend in ("RISING", "FALLING", "STABLE")))
        self.assertIn("not measurements, medical advice, or human predictions", speech)
        print("\\nPTAH — DETERMINISTIC MODEL STATE\\n" + speech)

    def test_18_tumor_disabled_regression_preserves_existing_paths(self):
        prior_doses = {"caffeine": 100.0, "theophylline": 200.0}
        implicit_off = engine.multi_emulate(prior_doses)
        default_legacy = engine.multi_emulate()
        explicit_off = engine.multi_emulate(prior_doses, tumor_enabled=False)
        self.assertEqual(default_legacy["compounds"], implicit_off["compounds"])
        self.assertEqual(default_legacy["rows"], implicit_off["rows"])
        self.assertEqual(implicit_off["compounds"], explicit_off["compounds"])
        self.assertEqual(implicit_off["rows"], explicit_off["rows"])
        mt_implicit_off = engine.multi_emulate({"methotrexate": 10.0})
        mt_explicit_off = engine.multi_emulate(
            {"methotrexate": 10.0}, tumor_enabled=False
        )
        self.assertEqual(mt_implicit_off["compounds"], mt_explicit_off["compounds"])
        self.assertEqual(mt_implicit_off["rows"], mt_explicit_off["rows"])
        self.assertNotIn(
            "tumor", mt_explicit_off["rows"][-1]["compounds"]["methotrexate"]["concentrations_mg_L"]
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
