import unittest
from datetime import datetime, timezone, timedelta
from dots_request_controls import (
    ALLOW, ABSTAIN, DENY, HashChainLedger, canonical_manifest_digest,
    detect_prohibited_data, evaluate_request_controls, ingest_request, sha256_hex,
)

NOW = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)

def authenticate_synthetic(approval):
    return approval.get("signature") == "SYNTHETIC-VALID:" + approval.get("subject_id", "")

def valid_request():
    content = b"synthetic evidence fixture only"
    fap_content = b"synthetic hospital financial assistance screening evidence"
    manifest = [
        {"content_bytes": content, "sha256": sha256_hex(content), "evidence_ref": "synthetic://fixture"},
        {"content_bytes": fap_content, "sha256": sha256_hex(fap_content), "evidence_ref": "synthetic://hospital-fap"},
    ]
    digest = canonical_manifest_digest(manifest)
    binding = {"payee_id": "SYNTHETIC-PAYEE-001", "amount_minor": 12500, "currency": "USD",
               "purpose": "synthetic residual bill", "funding_restriction": "synthetic-restricted-purpose",
               "evidence_digest": digest}
    approvals = []
    for subject, role in (("synthetic-A", "sponsor_finance_approver"), ("synthetic-B", "sponsor_program_approver")):
        approvals.append({**binding, "subject_id": subject, "role": role,
                          "signature": "SYNTHETIC-VALID:" + subject,
                          "expires_at": (NOW + timedelta(hours=1)).isoformat()})
    return {"evidence_manifest": manifest, "evidence_manifest_sha256": digest,
            "fap": {"provider_type": "HOSPITAL", "screening_type": "HOSPITAL_FINANCIAL_ASSISTANCE",
                    "screening_completed": True, "status": "DENIED",
                    "evidence_ref": "synthetic://hospital-fap", "reviewer_id": "synthetic-reviewer"},
            "approval_binding": binding, "approvals": approvals}

class RequestControlTests(unittest.TestCase):
    def setUp(self):
        self.ledger = HashChainLedger()

    def evaluate(self, req, logger=None, verifier=authenticate_synthetic):
        return evaluate_request_controls(req, policy_version="test-v2", decision_id="synthetic-decision",
                                         ledger_append=logger or self.ledger.append,
                                         authenticate_approver=verifier, now=NOW)

    def test_sensitive_fields_rejected_without_echo(self):
        reasons = detect_prohibited_data({"child_name": "Synthetic Child"})
        self.assertIn("PROHIBITED_SENSITIVE_FIELD", reasons)
        self.assertNotIn("Synthetic Child", repr(reasons))

    def test_ssn_pattern_rejected(self):
        self.assertIn("SSN_PATTERN_DETECTED", detect_prohibited_data({"note": "000-00-0000"}))

    def test_hash_mismatch_denied_and_safe_event_appended(self):
        req = valid_request(); req["evidence_manifest"][0]["sha256"] = "0" * 64
        result = self.evaluate(req)
        self.assertEqual(result["decision"], DENY)
        self.assertEqual(result["ledger_status"], "APPENDED")
        self.assertNotIn("content_bytes", repr(self.ledger.events))

    def test_approval_digest_must_bind_to_manifest(self):
        req = valid_request(); req["approval_binding"]["evidence_digest"] = "f" * 64
        for approval in req["approvals"]: approval["evidence_digest"] = "f" * 64
        self.assertEqual(self.evaluate(req)["decision"], ABSTAIN)

    def test_pending_fap_abstains(self):
        req = valid_request(); req["fap"]["screening_completed"] = False
        result = self.evaluate(req)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertIn("HOSPITAL_FAP_SCREENING_NOT_COMPLETED", result["reasons"])

    def test_not_applicable_fap_needs_written_reason(self):
        req = valid_request(); req["fap"]["status"] = "NOT_APPLICABLE"
        self.assertEqual(self.evaluate(req)["decision"], ABSTAIN)

    def test_same_identity_cannot_approve_twice(self):
        req = valid_request()
        req["approvals"][1]["subject_id"] = req["approvals"][0]["subject_id"]
        req["approvals"][1]["signature"] = req["approvals"][0]["signature"]
        self.assertEqual(self.evaluate(req)["decision"], DENY)

    def test_approval_binding_mismatch_abstains(self):
        req = valid_request(); req["approvals"][1]["amount_minor"] += 1
        self.assertEqual(self.evaluate(req)["decision"], ABSTAIN)

    def test_expired_approval_abstains(self):
        req = valid_request(); req["approvals"][0]["expires_at"] = (NOW - timedelta(seconds=1)).isoformat()
        self.assertEqual(self.evaluate(req)["decision"], ABSTAIN)

    def test_ledger_failure_abstains_and_never_executes(self):
        req = valid_request(); req["fap"]["screening_completed"] = False
        def broken(_): raise OSError("synthetic failure")
        result = self.evaluate(req, broken)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertFalse(result["execution_authorized"])
        self.assertEqual(result["ledger_status"], "APPEND_FAILED")

    def test_missing_ledger_abstains(self):
        req = valid_request(); req["fap"]["screening_completed"] = False
        result = evaluate_request_controls(req, policy_version="test-v2", decision_id="x",
                                           authenticate_approver=authenticate_synthetic, now=NOW)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertEqual(result["ledger_status"], "ABSTAIN_LOGGER_UNAVAILABLE")

    def test_complete_preflight_still_never_executes(self):
        result = self.evaluate(valid_request())
        self.assertEqual(result["decision"], ALLOW)
        self.assertEqual(result["status"], "CONTROL_PREFLIGHT_PASS_NO_EXECUTION")
        self.assertFalse(result["execution_authorized"])

    def test_invalid_request_is_logged_without_payload_and_denied(self):
        result = evaluate_request_controls("synthetic-invalid", policy_version="test-v2",
            decision_id="bad", ledger_append=self.ledger.append, now=NOW)
        self.assertEqual(result["decision"], DENY)
        self.assertEqual(result["ledger_status"], "APPENDED")
        self.assertNotIn("synthetic-invalid", repr(self.ledger.events))

    def test_invalid_request_without_ledger_abstains(self):
        result = evaluate_request_controls("synthetic-invalid", policy_version="test-v2",
                                           decision_id="bad", now=NOW)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertEqual(result["ledger_status"], "ABSTAIN_LOGGER_UNAVAILABLE")

    def test_invalid_request_ledger_failure_abstains(self):
        def broken(_): raise OSError("synthetic failure")
        result = evaluate_request_controls("synthetic-invalid", policy_version="test-v2",
            decision_id="bad", ledger_append=broken, now=NOW)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertEqual(result["ledger_status"], "APPEND_FAILED")

    def test_invalid_fap_status_abstains(self):
        req = valid_request(); req["fap"]["status"] = "MAGIC"
        self.assertEqual(self.evaluate(req)["decision"], ABSTAIN)

    def test_phi_ingestion_rejects_and_hash_only_logs(self):
        phi = {"patient_name": "Synthetic Person", "note": "MRN: ABCDE12345"}
        result = ingest_request(phi, policy_version="test-v2", decision_id="phi",
                                ledger_append=self.ledger.append, now=NOW)
        self.assertEqual(result["decision"], DENY)
        self.assertIsNone(result["request"])
        self.assertIn("payload_sha256", result)
        self.assertNotIn("Synthetic Person", repr(self.ledger.events))
        self.assertNotIn("ABCDE12345", repr(self.ledger.events))

    def test_phi_ingestion_abstains_if_audit_append_fails(self):
        def broken(_): raise OSError("synthetic failure")
        result = ingest_request({"ssn": "000-00-0000"}, policy_version="test-v2",
                                decision_id="phi", ledger_append=broken, now=NOW)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertEqual(result["status"], "ABSTAIN_AUDIT_APPEND_FAILED")

    def test_missing_approver_authentication_abstains(self):
        req = valid_request()
        self.assertEqual(self.evaluate(req, verifier=None)["decision"], ABSTAIN)

    def test_hospital_fap_reference_must_be_in_verified_manifest(self):
        req = valid_request(); req["fap"]["evidence_ref"] = "synthetic://unmanifested-fap"
        result = self.evaluate(req)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertIn("HOSPITAL_FAP_EVIDENCE_NOT_IN_VERIFIED_MANIFEST", result["reasons"])

    def test_missing_hospital_fap_evidence_abstains(self):
        req = valid_request(); req["fap"] = {"status": "DENIED"}
        result = self.evaluate(req)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertIn("HOSPITAL_FAP_SCREENING_EVIDENCE_MISSING", result["reasons"])

    def test_missing_manifest_abstains(self):
        req = valid_request(); req.pop("evidence_manifest_sha256")
        result = self.evaluate(req)
        self.assertEqual(result["decision"], ABSTAIN)
        self.assertIn("CANONICAL_MANIFEST_DIGEST_MISSING", result["reasons"])

    def test_hash_chain_links_and_detects_tampering(self):
        self.ledger.append({"status": "ABSTAIN", "reason_codes": ["SYNTHETIC_TEST"]})
        self.ledger.append({"status": "ABSTAIN", "reason_codes": ["SYNTHETIC_TEST_2"]})
        self.assertTrue(self.ledger.verify_chain())
        self.assertEqual(self.ledger.events[1]["previous_hash"], self.ledger.events[0]["event_hash"])
        self.ledger._canonical_events[0] = self.ledger._canonical_events[0].replace("SYNTHETIC_TEST", "ALTERED")
        self.assertFalse(self.ledger.verify_chain())

    def test_abstain_event_is_hash_chained_and_contains_no_phi(self):
        req = valid_request(); req["fap"]["screening_completed"] = False
        result = self.evaluate(req)
        self.assertEqual(result["decision"], ABSTAIN)
        event = self.ledger.events[-1]
        self.assertEqual(event["status"], "ABSTAIN")
        self.assertTrue(self.ledger.verify_chain())
        self.assertNotIn("content_bytes", repr(event))
        self.assertNotIn("SYNTHETIC-PAYEE-001", repr(event))

    def test_complete_synthetic_evidence_never_authorizes_execution(self):
        result = self.evaluate(valid_request())
        self.assertEqual(result["decision"], ALLOW)
        self.assertFalse(result["execution_authorized"])

if __name__ == "__main__":
    unittest.main()
