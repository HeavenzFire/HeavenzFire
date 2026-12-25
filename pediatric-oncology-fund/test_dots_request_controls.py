import unittest
from datetime import datetime, timezone, timedelta
from dots_request_controls import ALLOW, ABSTAIN, DENY, canonical_manifest_digest, detect_prohibited_data, evaluate_request_controls, sha256_hex

NOW=datetime(2026,12,24,12,0,tzinfo=timezone.utc)

def valid_request():
    content=b"synthetic evidence fixture only"
    digest=sha256_hex(content)
    manifest=[{"content_bytes":content,"sha256":digest,"evidence_ref":"synthetic://fixture"}]
    binding={"payee_id":"SYNTHETIC-PAYEE-001","amount_minor":12500,"currency":"USD",
             "purpose":"synthetic residual bill","funding_restriction":"synthetic-restricted-purpose",
             "evidence_digest":canonical_manifest_digest(manifest)}
    approvals=[]
    for subject,role in (("synthetic-A","sponsor_finance_approver"),("synthetic-B","sponsor_program_approver")):
        approvals.append({**binding,"subject_id":subject,"role":role,"authenticated":True,
                          "expires_at":(NOW+timedelta(hours=1)).isoformat()})
    return {"evidence_manifest":manifest,
            "fap":{"status":"DENIED","evidence_ref":"synthetic://fap","reviewer_id":"synthetic-reviewer"},
            "approval_binding":binding,"approvals":approvals}

class RequestControlTests(unittest.TestCase):
    def evaluate(self,req,logger=None):
        return evaluate_request_controls(req,policy_version="test-v1",decision_id="synthetic-decision",
                                         ledger_append=logger,now=NOW)

    def test_sensitive_fields_rejected_without_echo(self):
        reasons=detect_prohibited_data({"child_name":"Synthetic Child"})
        self.assertIn("PROHIBITED_SENSITIVE_FIELD",reasons)
        self.assertNotIn("Synthetic Child",repr(reasons))

    def test_ssn_pattern_rejected(self):
        self.assertIn("SSN_PATTERN_DETECTED",detect_prohibited_data({"note":"000-00-0000"}))

    def test_hash_mismatch_denied_and_safe_event_appended(self):
        req=valid_request(); req["evidence_manifest"][0]["sha256"]="0"*64
        events=[]; result=self.evaluate(req,events.append)
        self.assertEqual(result["decision"],DENY)
        self.assertEqual(result["ledger_status"],"APPENDED")
        self.assertNotIn("content_bytes",repr(events[0]))

    def test_approval_digest_must_bind_to_manifest(self):
        req=valid_request(); req["approval_binding"]["evidence_digest"]="f"*64
        for approval in req["approvals"]: approval["evidence_digest"]="f"*64
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],ABSTAIN)

    def test_pending_fap_abstains(self):
        req=valid_request(); req["fap"]={"status":"PENDING"}
        result=self.evaluate(req,lambda event:None)
        self.assertEqual(result["decision"],ABSTAIN)
        self.assertIn("FAP_ROUTE_UNRESOLVED",result["reasons"])

    def test_not_applicable_fap_needs_written_reason(self):
        req=valid_request(); req["fap"]={"status":"NOT_APPLICABLE"}
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],ABSTAIN)

    def test_same_identity_cannot_approve_twice(self):
        req=valid_request(); req["approvals"][1]["subject_id"]=req["approvals"][0]["subject_id"]
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],DENY)

    def test_approval_binding_mismatch_abstains(self):
        req=valid_request(); req["approvals"][1]["amount_minor"]+=1
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],ABSTAIN)

    def test_expired_approval_abstains(self):
        req=valid_request(); req["approvals"][0]["expires_at"]=(NOW-timedelta(seconds=1)).isoformat()
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],ABSTAIN)

    def test_ledger_failure_abstains_and_never_executes(self):
        req=valid_request(); req["fap"]={"status":"PENDING"}
        def broken(_): raise OSError("synthetic failure")
        result=self.evaluate(req,broken)
        self.assertEqual(result["decision"],ABSTAIN)
        self.assertFalse(result["execution_authorized"])
        self.assertEqual(result["ledger_status"],"APPEND_FAILED")

    def test_missing_ledger_abstains(self):
        req=valid_request(); req["fap"]={"status":"PENDING"}
        result=self.evaluate(req)
        self.assertEqual(result["decision"],ABSTAIN)
        self.assertEqual(result["ledger_status"],"ABSTAIN_LOGGER_UNAVAILABLE")

    def test_complete_preflight_still_never_executes(self):
        result=self.evaluate(valid_request())
        self.assertEqual(result["decision"],ALLOW)
        self.assertEqual(result["status"],"CONTROL_PREFLIGHT_PASS_NO_EXECUTION")
        self.assertFalse(result["execution_authorized"])

    def test_invalid_request_is_logged_without_payload_and_denied(self):
        events=[]
        result=self.evaluate("not-a-request",events.append)
        self.assertEqual(result["decision"],DENY)
        self.assertEqual(result["ledger_status"],"APPENDED")
        self.assertEqual(events[0]["reason_codes"],["REQUEST_OBJECT_INVALID"])
        self.assertNotIn("not-a-request",repr(events[0]))
        self.assertFalse(result["execution_authorized"])

    def test_invalid_request_without_ledger_abstains(self):
        result=self.evaluate("not-a-request")
        self.assertEqual(result["decision"],ABSTAIN)
        self.assertEqual(result["ledger_status"],"ABSTAIN_LOGGER_UNAVAILABLE")
        self.assertFalse(result["execution_authorized"])

    def test_invalid_request_ledger_failure_abstains(self):
        def broken(_): raise OSError("synthetic failure")
        result=self.evaluate("not-a-request",broken)
        self.assertEqual(result["decision"],ABSTAIN)
        self.assertEqual(result["ledger_status"],"APPEND_FAILED")
        self.assertFalse(result["execution_authorized"])

    def test_invalid_fap_status_denied(self):
        req=valid_request(); req["fap"]={"status":"MAGIC"}
        self.assertEqual(self.evaluate(req,lambda event:None)["decision"],DENY)

if __name__=="__main__":
    unittest.main()
