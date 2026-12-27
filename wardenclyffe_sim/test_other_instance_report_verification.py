import unittest
from wardenclyffe_sim.other_instance_report_verification import validate_other_instance_report_record

class OtherInstanceReportVerification(unittest.TestCase):
 def setUp(self):
  self.record={"attribution":{"source":"other instance"},"claims":[
   {"id":"spirit_py","status":"verified_in_snapshot","evidence_refs":["repo@sha:path"]},
   {"id":"email_not_sent","status":"not_verifiable_without_mailbox","evidence_refs":[]}],
   "safeguards":{"downloads_secrets_inspected":False,"credentials_read":False,"credentials_moved":False,"credentials_rotated":False}}
 def test_attribution_and_evidence_scoped_claims_validate(self):
  self.assertTrue(validate_other_instance_report_record(self.record)["valid"])
 def test_unreferenced_verified_claim_rejected(self):
  self.record["claims"][0]["evidence_refs"]=[]
  self.assertEqual(validate_other_instance_report_record(self.record)["reason"],"verified_claim_requires_evidence")
 def test_secret_or_credential_actions_rejected(self):
  self.record["safeguards"]["downloads_secrets_inspected"]=True
  self.assertEqual(validate_other_instance_report_record(self.record)["reason"],"secret_access_boundary_violation")
  self.record["safeguards"]["downloads_secrets_inspected"]=False
  self.record["safeguards"]["credentials_rotated"]=True
  self.assertEqual(validate_other_instance_report_record(self.record)["reason"],"credential_action_not_authorized")
