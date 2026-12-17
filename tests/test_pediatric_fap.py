import tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from security.pediatric_fap import (
 Decision,PediatricEvidence,FAPStatus,evaluate,DecisionLedger,verify_ledger,
 PAYMENT_ENABLED,PaymentDisabledError,execute_payment,evaluate_sla,SLA_STAGES
)
NOW=1800000000.0
def ev(**kw):
 d=dict(case_id="fixture-case",nonce="nonce-1",sequence=1,issued_at=NOW-10,
  fap_status=FAPStatus.EXHAUSTED,fap_determination_verified=True,eligibility_verified=True,
  clinical_urgency_reviewed=True,guardian_consent_verified=True,conflict=False,
  verified_fraud_or_tampering=False,provenance="fixture:sha256:abc")
 d.update(kw);return PediatricEvidence(**d)
class PediatricFAPTests(unittest.TestCase):
 def test_fap_unknown_abstains(self): self.assertEqual(evaluate(ev(fap_status="unknown"),NOW).decision,Decision.ABSTAIN)
 def test_fap_pending_abstains(self): self.assertEqual(evaluate(ev(fap_status="pending"),NOW).decision,Decision.ABSTAIN)
 def test_fap_approved_available_does_not_skip_hospital_aid(self): self.assertEqual(evaluate(ev(fap_status="approved_available"),NOW).decision,Decision.ABSTAIN)
 def test_fap_exhausted_verified_allows_nonpayment_review_only(self): self.assertEqual(evaluate(ev(),NOW,lambda _:True).decision,Decision.ALLOW)
 def test_verified_ineligible_final_fap_disposition_allows_review(self): self.assertEqual(evaluate(ev(fap_status="verified_ineligible"),NOW,lambda _:True).decision,Decision.ALLOW)
 def test_unverified_fap_determination_abstains(self): self.assertEqual(evaluate(ev(fap_determination_verified=None),NOW).decision,Decision.ABSTAIN)
 def test_fap_false_verification_abstains_not_assumes(self): self.assertEqual(evaluate(ev(fap_determination_verified=False),NOW).decision,Decision.ABSTAIN)
 def test_missing_guardian_consent_abstains(self): self.assertEqual(evaluate(ev(guardian_consent_verified=None),NOW).decision,Decision.ABSTAIN)
 def test_denied_guardian_consent_denies(self): self.assertEqual(evaluate(ev(guardian_consent_verified=False),NOW).decision,Decision.DENY)
 def test_conflict_abstains_and_tampering_denies(self):
  self.assertEqual(evaluate(ev(conflict=True),NOW).decision,Decision.ABSTAIN)
  self.assertEqual(evaluate(ev(verified_fraud_or_tampering=True),NOW).decision,Decision.DENY)
 def test_stale_evidence_abstains(self): self.assertEqual(evaluate(ev(issued_at=NOW-90000),NOW).decision,Decision.ABSTAIN)
 def test_ledger_hash_chain_independently_verifies_and_survives_restart(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/"ledger.jsonl";ledger=DecisionLedger(p,lambda _:True);e=ev();r=evaluate(e,NOW,lambda _:True)
   r=evaluate(e,NOW,lambda _:True);stored=ledger.append(e,r,NOW);self.assertEqual(stored.decision,Decision.ALLOW)
   self.assertTrue(verify_ledger(p)["valid"]);reopened=DecisionLedger(p)
   replay=reopened.append(e,r,NOW);self.assertEqual(replay.decision,Decision.DENY)
 def test_ledger_sequence_gap_abstains(self):
  with tempfile.TemporaryDirectory() as d:
   ledger=DecisionLedger(Path(d)/"ledger.jsonl");e=ev(sequence=2)
   self.assertEqual(ledger.append(e,evaluate(e,NOW),NOW).decision,Decision.ABSTAIN)
 def test_ledger_tamper_fails_independent_verification(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/"ledger.jsonl";e=ev();DecisionLedger(p,lambda _:True).append(e,evaluate(e,NOW,lambda _:True),NOW)
   p.write_text(p.read_text().replace('"decision":1','"decision":0'))
   self.assertFalse(verify_ledger(p)["valid"])
 def test_payment_is_disabled_even_after_allow(self):
  self.assertFalse(PAYMENT_ENABLED)
  with self.assertRaises(PaymentDisabledError):execute_payment(amount=1)
 def test_sla_stage_deadlines_abstain_and_escalate(self):
  result=evaluate_sla(NOW-13*3600,NOW,{"intake_validation"})
  self.assertEqual(result["decision"],Decision.ABSTAIN);self.assertEqual(result["escalation_role"],"Clinical reviewer")
 def test_sla_72h_breach_abstains(self):
  result=evaluate_sla(NOW-73*3600,NOW,{x[0] for x in SLA_STAGES[:-1]})
  self.assertEqual(result["decision"],Decision.ABSTAIN);self.assertTrue(result["overall_breach"])
 def test_sla_complete_stages_still_requires_external_gate(self):
  result=evaluate_sla(NOW-70*3600,NOW,{x[0] for x in SLA_STAGES})
  self.assertEqual(result["decision"],Decision.ABSTAIN)
 def test_invalid_clock_abstains(self): self.assertEqual(evaluate_sla(NOW+10,NOW,set())["decision"],Decision.ABSTAIN)

 def test_missing_attestation_verifier_abstains(self):
  self.assertEqual(evaluate(ev(),NOW).decision,Decision.ABSTAIN)
 def test_attestation_verifier_exception_abstains(self):
  self.assertEqual(evaluate(ev(),NOW,lambda _:(_ for _ in ()).throw(RuntimeError())).decision,Decision.ABSTAIN)


 def test_ledger_refuses_forged_allow_without_its_own_verifier(self):
  from security.pediatric_fap.workflow import DecisionResult
  with tempfile.TemporaryDirectory() as d:
   e=ev();result=DecisionResult(Decision.ALLOW,"eligible_for_nonpayment_support_review_only","a"*64)
   stored=DecisionLedger(Path(d)/"ledger.jsonl").append(e,result,NOW)
   self.assertEqual(stored.decision,Decision.ABSTAIN)


 def test_ledger_fsync_error_abstains_and_rolls_back_append(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/"ledger.jsonl";e=ev();ledger=DecisionLedger(p,lambda _:True);result=evaluate(e,NOW,lambda _:True)
   with patch("security.pediatric_fap.workflow.os.fsync",side_effect=OSError("fsync failure")):
    stored=ledger.append(e,result,NOW)
   self.assertEqual(stored.decision,Decision.ABSTAIN)
   self.assertTrue(verify_ledger(p)["valid"]);self.assertEqual(verify_ledger(p)["count"],0)

if __name__=="__main__":unittest.main()
