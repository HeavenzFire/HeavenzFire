import unittest

from azazel_physiology import (
    Circulation, Respiration, HormoneParameters, hormone_derivative,
    receptor_occupancy, ImmuneParameters, immune_derivative,
    MetabolicFluxes, substrate_derivative, NeuronParameters,
    membrane_voltage_derivative_mv_per_ms, homeostatic_pid,
    PBPKCompartment, ResearchState, euler_step,
)


class PhysiologyKernelTests(unittest.TestCase):
    def test_cardiac_output_unit_conversion(self):
        c = Circulation(heart_rate_bpm=60, stroke_volume_ml=70,
                        systemic_vascular_resistance_mmhg_min_per_l=1)
        self.assertAlmostEqual(c.cardiac_output_l_min, 4.2)

    def test_map_product(self):
        c = Circulation(60, 70, 20)
        self.assertAlmostEqual(c.mean_arterial_pressure_mmhg, 84.0)

    def test_alveolar_ventilation(self):
        r = Respiration(0.5, 0.15, 12, 15, 0.98, 100)
        self.assertAlmostEqual(r.alveolar_ventilation_l_min, 4.2)

    def test_oxygen_content_equation(self):
        r = Respiration(0.5, 0.15, 12, 15, 1.0, 100)
        self.assertAlmostEqual(r.arterial_oxygen_content_ml_dl, 20.4)

    def test_hormone_steady_state(self):
        p = HormoneParameters(2.0, 0.5, 4.0)
        self.assertAlmostEqual(hormone_derivative(4.0, p), 0.0)

    def test_receptor_occupancy_bounds(self):
        self.assertAlmostEqual(receptor_occupancy(4.0, 4.0), 0.5)
        self.assertEqual(receptor_occupancy(0.0, 4.0), 0.0)
        with self.assertRaises(ValueError):
            receptor_occupancy(1.0, 0.0)

    def test_immune_zero_population_is_finite(self):
        p = ImmuneParameters(0.1, 100, 0.2, 0.05)
        self.assertAlmostEqual(immune_derivative(0, 3, p), 0.6)

    def test_metabolic_mass_balance(self):
        f = MetabolicFluxes(10, 7, 2)
        self.assertAlmostEqual(substrate_derivative(f), 5)

    def test_neuron_zero_current_at_reversal(self):
        p = NeuronParameters(1.0, {"Na": 0.0}, {"Na": 50.0})
        self.assertAlmostEqual(
            membrane_voltage_derivative_mv_per_ms(50.0, 0.0, p), 0.0
        )

    def test_homeostatic_controller_saturates(self):
        self.assertEqual(homeostatic_pid(10, 0, 0, 2, 0, 0, -1, 1), 1)

    def test_pbpk_compartment_equilibrium(self):
        c = PBPKCompartment("liver", 10, 2, 1, 5, 0)
        self.assertAlmostEqual(c.amount_derivative_umol_min(), 0.0)

    def test_pbpk_compartment_direction(self):
        c = PBPKCompartment("tissue", 0, 2, 1, 5, 0)
        self.assertGreater(c.amount_derivative_umol_min(), 0)

    def test_research_state_rejects_nan(self):
        s = ResearchState({"glucose": float("nan")})
        with self.assertRaises(ValueError):
            s.validate()

    def test_euler_requires_positive_step(self):
        self.assertAlmostEqual(euler_step(1, 2, 0.5), 2)
        with self.assertRaises(ValueError):
            euler_step(1, 2, 0)


if __name__ == "__main__":
    unittest.main()
