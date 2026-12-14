import unittest
from azazel_person import AzazelDigitalPerson, PBPKModel, SensoryFrame, CommanderPolicy

class AzazelTests(unittest.TestCase):
    def test_identity_truth_boundary(self):
        a=AzazelDigitalPerson()
        self.assertEqual(a.identity.ontology,"digital_human_emulation")
        self.assertFalse(a.identity.consciousness_claim)
        self.assertEqual(a.snapshot()["ontology"],"emulation_not_biological_human")
    def test_sensory_ingest_and_provenance(self):
        a=AzazelDigitalPerson(); a.perceive(SensoryFrame("audio","local://sample",0.9))
        self.assertEqual(len(a.senses),1); self.assertTrue(a.memory.verify())
    def test_invalid_sensory_confidence_rejected(self):
        with self.assertRaises(ValueError): AzazelDigitalPerson().perceive(SensoryFrame("image","x",1.2))
    def test_affect_bounds(self):
        a=AzazelDigitalPerson(); self.assertEqual(a.set_affect(.5,.7,.1).label,"engaged")
        with self.assertRaises(ValueError): a.set_affect(2,0,0)
    def test_physiology_load_and_input_validation(self):
        p=AzazelDigitalPerson().body; s=p.update_load(.5,30)
        self.assertGreater(s.fatigue,0); self.assertLess(s.energy,1)
        with self.assertRaises(ValueError): p.update_load(2,5)
    def test_pbpk_mass_balance_and_elimination(self):
        m=PBPKModel(central=10); before=sum(m.amounts.values()); out=m.step(.01)
        self.assertAlmostEqual(sum(out.values()),before,places=8)
        self.assertGreater(out["eliminated"],0)
    def test_pbpk_rejects_unstable_or_invalid_steps(self):
        with self.assertRaises(ValueError): PBPKModel().step(0)
        with self.assertRaises(ValueError): PBPKModel(central=10,k_el=10).step(1)
    def test_memory_chain_detects_tampering(self):
        a=AzazelDigitalPerson(); a.memory.append("note",{"x":1})
        self.assertTrue(a.memory.verify()); a.memory.events[0].payload["x"]=2
        self.assertFalse(a.memory.verify())
    def test_rest_cycle_and_state_persistence_events(self):
        a=AzazelDigitalPerson(); a.set_mode("working"); a.set_mode("rest")
        self.assertEqual(a.snapshot()["mode"],"rest"); self.assertTrue(a.memory.verify())
    def test_commander_allowlist_and_approval(self):
        p=CommanderPolicy()
        self.assertTrue(p.authorize("research.read"))
        self.assertFalse(p.authorize("shell.execute"))
        self.assertFalse(p.authorize("avatar.animate"))
        self.assertTrue(p.authorize("avatar.animate","session-approval"))

if __name__=="__main__": unittest.main()
