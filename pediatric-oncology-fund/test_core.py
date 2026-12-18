import unittest
from datetime import datetime,timedelta,timezone
from core import *

def cfg(**kw):
    d=dict(foundation_name="Example Foundation",foundation_identity_confirmed=True,
      geography=Geography.TEXAS,service_enabled=True,payment_execution_enabled=False)
    d.update(kw); return ProgramConfig(**d)
def req(**kw):
    d=dict(case_id="CASE-ABCDEF123456",child_age_years=8,residence_state="TX",
      pediatric_oncology_scope_confirmed=True,active_treatment=True,requested_amount_minor_units=125000,
      need_category="HOUSING",consent_to_minimum_verification=True,
      verification_method=VerificationMethod.PROVIDER_MINIMUM_CONFIRMATION)
    d.update(kw); return FamilyRequest(**d)

class EligibilityTests(unittest.TestCase):
    def test_texas_match_still_requires_human_signoff(self):
        x=evaluate_eligibility(req(),cfg()); self.assertEqual(x.status,CaseStatus.APPROVED); self.assertTrue(x.requires_human)
    def test_national_scope_is_configurable(self):
        self.assertEqual(evaluate_eligibility(req(residence_state="CA"),cfg(geography=Geography.NATIONAL)).status,CaseStatus.APPROVED)
    def test_undecided_scope_routes_to_human(self):
        self.assertEqual(evaluate_eligibility(req(),cfg(geography=Geography.UNDECIDED)).status,CaseStatus.HUMAN_REVIEW)
    def test_out_of_scope_is_not_auto_rejected(self):
        self.assertEqual(evaluate_eligibility(req(residence_state="CA"),cfg()).status,CaseStatus.HUMAN_REVIEW)
    def test_missing_verification_is_pending(self):
        self.assertEqual(evaluate_eligibility(req(verification_method=None),cfg()).status,CaseStatus.VERIFICATION_PENDING)
    def test_ambiguity_routes_to_human(self):
        self.assertEqual(evaluate_eligibility(req(ambiguous=True),cfg()).status,CaseStatus.HUMAN_REVIEW)
    def test_unconfirmed_foundation_routes_to_human(self):
        self.assertEqual(evaluate_eligibility(req(),cfg(foundation_name=None,foundation_identity_confirmed=False)).status,CaseStatus.HUMAN_REVIEW)

class SafetyTests(unittest.TestCase):
    def test_two_approvers_only_create_dry_run_intent(self):
        d=evaluate_eligibility(req(),cfg())
        self.assertFalse(payment_intent_allowed(decision=d,config=cfg(),approver_roles=["one"])[0])
        ok,why=payment_intent_allowed(decision=d,config=cfg(),approver_roles=["one","two"])
        self.assertTrue(ok); self.assertEqual(why,"DRY_RUN_INTENT_ONLY_NO_FUNDS_MOVE")
    def test_execution_setting_is_rejected(self):
        d=evaluate_eligibility(req(),cfg())
        self.assertEqual(payment_intent_allowed(decision=d,config=cfg(payment_execution_enabled=True),approver_roles=["a","b"]),(False,"EXECUTION_DISABLED_BY_DESIGN"))
    def test_ledger_hash_chain_and_idempotency(self):
        l=AppendOnlyLedger()
        args=dict(event_id="E1",event_type="AWARD_INTENT",fund_id="F1",amount_minor_units=10000,
          currency="USD",source_account="FUND:F1",destination_account="FAMILY:CASE-ABCDEF123456",
          idempotency_key="award-1",case_token="CASE-ABCDEF123456")
        l.record_intent(**args); self.assertTrue(l.verify_chain())
        with self.assertRaises(ValueError): l.record_intent(**args)
        self.assertEqual(len(l.events),1)
    def test_ledger_rejects_zero(self):
        with self.assertRaises(ValueError):
            AppendOnlyLedger().record_intent(event_id="E",event_type="INTENT",fund_id="F",amount_minor_units=0,
              currency="USD",source_account="A",destination_account="B",idempotency_key="k")
    def test_72_hour_clock_requires_aware_time(self):
        t=datetime(2026,1,1,tzinfo=timezone.utc)
        self.assertEqual(hours_remaining(t,t+timedelta(hours=24)),48)
        with self.assertRaises(ValueError): hours_remaining(datetime(2026,1,1),datetime(2026,1,2))

if __name__=="__main__": unittest.main()
