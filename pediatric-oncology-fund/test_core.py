import hashlib
import unittest
from dataclasses import replace
from datetime import datetime, timedelta, timezone

from core import *


NOW = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
DESTINATION = hashlib.sha256(b"test-payee-reference").hexdigest()
KEYS = {"issuer-a":"issuer-test-key", "approver-a":"approver-a-test-key", "approver-b":"approver-b-test-key"}


def test_sign(key_id, payload):
    return hashlib.sha256((KEYS[key_id]).encode() + payload).hexdigest()


def test_verifier(key_id, payload, signature):
    return key_id in KEYS and test_sign(key_id, payload) == signature


def signed_verification(case_id="CASE-ABCDEF123456", *, issued=None, expires=None, nonce="verify-1"):
    record = SignedVerification(
        record_id="VER-1", case_token=case_id,
        method=VerificationMethod.PROVIDER_MINIMUM_CONFIRMATION,
        issuer_id="issuer-a", evidence_digest=hashlib.sha256(b"minimum-fact").hexdigest(),
        issued_at=(issued or NOW - timedelta(minutes=5)).isoformat(),
        expires_at=(expires or NOW + timedelta(hours=2)).isoformat(),
        nonce=nonce, signature="pending",
    )
    return replace(record, signature=test_sign(record.issuer_id, verification_signing_payload(record)))


def signed_approval(principal, approval_id, nonce, *, case_id="CASE-ABCDEF123456",
                    fund="F1", amount=10000, destination=DESTINATION,
                    issued=None, expires=None):
    record = SignedApproval(
        approval_id=approval_id, principal_id=principal, case_token=case_id,
        fund_id=fund, amount_minor_units=amount, destination_digest=destination,
        issued_at=(issued or NOW - timedelta(minutes=2)).isoformat(),
        expires_at=(expires or NOW + timedelta(minutes=30)).isoformat(),
        nonce=nonce, signature="pending",
    )
    return replace(record, signature=test_sign(principal, approval_signing_payload(record)))


def cfg(**kw):
    data = dict(foundation_name="Example Foundation", foundation_identity_confirmed=True,
                geography=Geography.TEXAS, service_enabled=True, payment_execution_enabled=False)
    data.update(kw)
    return ProgramConfig(**data)


def req(**kw):
    data = dict(case_id="CASE-ABCDEF123456", child_age_years=8, residence_state="TX",
                pediatric_oncology_scope_confirmed=True, active_treatment=True,
                requested_amount_minor_units=125000, need_category="HOUSING",
                consent_to_minimum_verification=True,
                verification_method=VerificationMethod.PROVIDER_MINIMUM_CONFIRMATION,
                verification_record=signed_verification())
    data.update(kw)
    return FamilyRequest(**data)


def approvals():
    return (signed_approval("approver-a", "A1", "nonce-a"),
            signed_approval("approver-b", "A2", "nonce-b"))


def allow_intent(decision=None, config=None, records=None, registry=None, **kw):
    return payment_intent_allowed(
        decision=decision or evaluate_eligibility(req(), cfg(), verification_verifier=test_verifier, now=NOW),
        config=config or cfg(), approvals=records if records is not None else approvals(),
        approval_verifier=test_verifier, case_token="CASE-ABCDEF123456",
        fund_id="F1", amount_minor_units=10000, destination_digest=DESTINATION,
        now=NOW, approval_nonce_registry=registry or ApprovalNonceRegistry(), **kw,
    )


class EligibilityTests(unittest.TestCase):
    def test_disabled_program_never_approves_eligibility(self):
        result = evaluate_eligibility(
            req(), cfg(service_enabled=False),
            verification_verifier=test_verifier, now=NOW,
        )
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)
        self.assertEqual(
            result.reason_codes,
            ("PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL",),
        )

    def test_signed_verification_and_human_signoff(self):
        result = evaluate_eligibility(req(), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.APPROVED)
        self.assertTrue(result.requires_human)

    def test_claimed_enum_alone_is_not_verification(self):
        result = evaluate_eligibility(req(verification_record=None), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.VERIFICATION_PENDING)
        self.assertIn("SIGNED_VERIFICATION_REQUIRED", result.reason_codes[0])

    def test_unavailable_trusted_verifier_fails_closed(self):
        result = evaluate_eligibility(req(), cfg(), now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)
        self.assertEqual(result.reason_codes, ("TRUSTED_ISSUER_VERIFIER_UNAVAILABLE",))

    def test_forged_verification_signature_fails(self):
        record = replace(signed_verification(), signature="forged")
        result = evaluate_eligibility(req(verification_record=record), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)
        self.assertEqual(result.reason_codes, ("VERIFICATION_SIGNATURE_INVALID",))

    def test_expired_verification_fails(self):
        record = signed_verification(expires=NOW - timedelta(seconds=1))
        result = evaluate_eligibility(req(verification_record=record), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)
        self.assertEqual(result.reason_codes, ("VERIFICATION_EXPIRED_OR_NOT_YET_VALID",))

    def test_revoked_verification_nonce_fails(self):
        record = signed_verification(nonce="revoked-1")
        result = evaluate_eligibility(req(verification_record=record), cfg(), verification_verifier=test_verifier,
                                      now=NOW, revoked_verification_nonces={"revoked-1"})
        self.assertEqual(result.reason_codes, ("VERIFICATION_NONCE_REVOKED",))

    def test_verification_is_case_bound(self):
        record = signed_verification(case_id="CASE-OTHER123456")
        result = evaluate_eligibility(req(verification_record=record), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.reason_codes, ("VERIFICATION_CASE_BINDING_MISMATCH",))

    def test_national_scope_is_configurable(self):
        result = evaluate_eligibility(req(residence_state="CA"), cfg(geography=Geography.NATIONAL),
                                      verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.APPROVED)

    def test_undecided_scope_routes_to_human(self):
        result = evaluate_eligibility(req(), cfg(geography=Geography.UNDECIDED),
                                      verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)

    def test_out_of_scope_is_not_auto_rejected(self):
        result = evaluate_eligibility(req(residence_state="CA"), cfg(),
                                      verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)

    def test_ambiguity_routes_to_human(self):
        result = evaluate_eligibility(req(ambiguous=True), cfg(), verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)

    def test_unconfirmed_foundation_routes_to_human(self):
        result = evaluate_eligibility(req(), cfg(foundation_name=None, foundation_identity_confirmed=False),
                                      verification_verifier=test_verifier, now=NOW)
        self.assertEqual(result.status, CaseStatus.HUMAN_REVIEW)


class ApprovalTests(unittest.TestCase):
    def test_two_scoped_signed_approvals_allow_dry_run_only(self):
        result = allow_intent()
        self.assertEqual(result, (True, "DRY_RUN_INTENT_ONLY_NO_FUNDS_MOVE"))

    def test_one_approval_is_insufficient(self):
        self.assertEqual(allow_intent(records=approvals()[:1]), (False, "EXACTLY_TWO_APPROVALS_REQUIRED"))

    def test_same_principal_cannot_count_twice(self):
        records = (signed_approval("approver-a", "A1", "nonce-a"),
                   signed_approval("approver-a", "A2", "nonce-b"))
        self.assertEqual(allow_intent(records=records), (False, "TWO_DISTINCT_AUTHENTICATED_PRINCIPALS_REQUIRED"))

    def test_changed_amount_invalidates_scope(self):
        records = (signed_approval("approver-a", "A1", "nonce-a", amount=10001),
                   signed_approval("approver-b", "A2", "nonce-b", amount=10001))
        self.assertEqual(allow_intent(records=records), (False, "APPROVAL_SCOPE_MISMATCH"))

    def test_changed_destination_invalidates_scope(self):
        other = hashlib.sha256(b"other-payee").hexdigest()
        records = (signed_approval("approver-a", "A1", "nonce-a", destination=other),
                   signed_approval("approver-b", "A2", "nonce-b", destination=other))
        self.assertEqual(allow_intent(records=records), (False, "APPROVAL_SCOPE_MISMATCH"))

    def test_forged_approval_signature_fails(self):
        records = (replace(approvals()[0], signature="forged"), approvals()[1])
        self.assertEqual(allow_intent(records=records), (False, "APPROVAL_SIGNATURE_INVALID"))

    def test_expired_approval_fails(self):
        expired = signed_approval("approver-a", "A1", "nonce-a", expires=NOW - timedelta(seconds=1))
        self.assertEqual(allow_intent(records=(expired, approvals()[1])), (False, "APPROVAL_EXPIRED_OR_NOT_YET_VALID"))

    def test_replayed_or_revoked_nonce_fails(self):
        self.assertEqual(allow_intent(revoked_approval_nonces={"nonce-a"}),
                         (False, "APPROVAL_NONCE_REUSED_OR_REVOKED"))

    def test_same_signed_approvals_cannot_be_reused_across_calls(self):
        registry = ApprovalNonceRegistry()
        records = approvals()
        self.assertEqual(allow_intent(records=records, registry=registry),
                         (True, "DRY_RUN_INTENT_ONLY_NO_FUNDS_MOVE"))
        self.assertEqual(allow_intent(records=records, registry=registry),
                         (False, "APPROVAL_NONCE_ALREADY_CONSUMED"))

    def test_duplicate_nonce_fails(self):
        records = (signed_approval("approver-a", "A1", "same"),
                   signed_approval("approver-b", "A2", "same"))
        self.assertEqual(allow_intent(records=records), (False, "APPROVAL_NONCE_REUSED_OR_REVOKED"))

    def test_missing_verifier_fails_closed(self):
        result = payment_intent_allowed(
            decision=evaluate_eligibility(req(), cfg(), verification_verifier=test_verifier, now=NOW),
            config=cfg(), approvals=approvals(), case_token="CASE-ABCDEF123456", fund_id="F1",
            amount_minor_units=10000, destination_digest=DESTINATION, now=NOW,
        )
        self.assertEqual(result, (False, "TRUSTED_APPROVAL_VERIFIER_UNAVAILABLE"))

    def test_disabled_program_blocks_payment_intent(self):
        result = allow_intent(config=cfg(service_enabled=False))
        self.assertEqual(
            result,
            (False, "PROGRAM_DISABLED_PENDING_GOVERNANCE_APPROVAL"),
        )

    def test_execution_remains_disabled(self):
        result = allow_intent(config=cfg(payment_execution_enabled=True))
        self.assertEqual(result, (False, "EXECUTION_DISABLED_BY_DESIGN"))


class LedgerAndClockTests(unittest.TestCase):
    def test_ledger_hash_chain_and_idempotency(self):
        ledger = AppendOnlyLedger()
        args = dict(event_id="E1", event_type="AWARD_INTENT", fund_id="F1", amount_minor_units=10000,
                    currency="USD", source_account="FUND:F1", destination_account="FAMILY:CASE-ABCDEF123456",
                    idempotency_key="award-1", case_token="CASE-ABCDEF123456")
        ledger.record_intent(**args)
        self.assertTrue(ledger.verify_chain())
        with self.assertRaises(ValueError):
            ledger.record_intent(**args)
        self.assertEqual(len(ledger.events), 1)

    def test_ledger_rejects_zero(self):
        with self.assertRaises(ValueError):
            AppendOnlyLedger().record_intent(event_id="E", event_type="INTENT", fund_id="F",
                amount_minor_units=0, currency="USD", source_account="A", destination_account="B",
                idempotency_key="k")

    def test_72_hour_clock_requires_aware_time(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.assertEqual(hours_remaining(start, start + timedelta(hours=24)), 48)
        with self.assertRaises(ValueError):
            hours_remaining(datetime(2026, 1, 1), datetime(2026, 1, 2))



class ConfigParsingTests(unittest.TestCase):
    def test_config_requires_real_json_booleans(self):
        base = {"program": {"foundation_name": None, "foundation_identity_confirmed": False,
                            "geography": "UNDECIDED", "service_enabled": False,
                            "age_max_years": 21, "require_active_treatment": True},
                "payment": {"execution_enabled": False}}
        parsed = ProgramConfig.from_mapping(base)
        self.assertEqual(parsed.geography, Geography.UNDECIDED)
        self.assertFalse(parsed.payment_execution_enabled)
        for section, key in (("program", "service_enabled"),
                             ("program", "foundation_identity_confirmed"),
                             ("payment", "execution_enabled")):
            invalid = {"program": dict(base["program"]), "payment": dict(base["payment"])}
            invalid[section][key] = "false"
            with self.assertRaises(ValueError):
                ProgramConfig.from_mapping(invalid)

    def test_config_rejects_boolean_age_and_negative_age(self):
        base = {"program": {"foundation_identity_confirmed": False, "service_enabled": False,
                            "require_active_treatment": True, "age_max_years": 21},
                "payment": {"execution_enabled": False}}
        for age in (True, -1, 2.5):
            invalid = {"program": dict(base["program"]), "payment": dict(base["payment"])}
            invalid["program"]["age_max_years"] = age
            with self.assertRaises(ValueError):
                ProgramConfig.from_mapping(invalid)

if __name__ == "__main__":
    unittest.main()
