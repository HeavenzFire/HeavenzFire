import unittest
from security.g4_protection import (age_gate, detect_omissions, seal_record,
    verify_chain, validate_cookie_free_headers, COOKIELESS_HEADERS)

def chain():
    a = seal_record(1, None, {"event": "consent", "actor": "user"})
    b = seal_record(2, a["hash"], {"event": "export", "purpose": "backup"})
    return [a, b]

class Integrity(unittest.TestCase):
    def test_valid(self): self.assertTrue(verify_chain(chain()).ok)
    def test_tamper(self):
        x=chain(); x[0]["record"]["actor"]="attacker"
        self.assertEqual(verify_chain(x).code,"digest_mismatch")
    def test_delete(self): self.assertEqual(verify_chain([chain()[1]]).code,"sequence_gap_or_reorder")
    def test_reorder(self): self.assertEqual(verify_chain(chain()[::-1]).code,"sequence_gap_or_reorder")
    def test_link(self):
        x=chain(); x[1]["previous_hash"]="0"*64
        self.assertEqual(verify_chain(x).code,"chain_link_mismatch")
    def test_extra_field(self):
        x=chain(); x[0]["trusted"]=True
        self.assertEqual(verify_chain(x).code,"record_fields_invalid")
    def test_nan(self):
        with self.assertRaises(ValueError): seal_record(1,None,{"n":float("nan")})
    def test_boolean_sequence_in_record_rejected(self):\n        x=chain(); x[0]["sequence"]=True\n        self.assertEqual(verify_chain(x).code,"sequence_gap_or_reorder")\n    def test_bool_sequence(self):
        with self.assertRaises(ValueError): seal_record(True,None,{})

class Omissions(unittest.TestCase):
    def test_complete(self): self.assertTrue(detect_omissions(chain(),[1,2],["event"]).ok)
    def test_gap(self): self.assertEqual(detect_omissions(chain(),[1,3]).code,"omission_or_order_mismatch")
    def test_missing_field(self):
        x=[seal_record(1,None,{"event":"login"})]
        self.assertEqual(detect_omissions(x,[1],["actor"]).code,"required_field_omitted")
    def test_empty_field(self):
        x=[seal_record(1,None,{"actor":""})]
        self.assertEqual(detect_omissions(x,[1],["actor"]).code,"required_field_omitted")
    def test_boolean_observed_sequence_rejected(self):\n        x=[seal_record(1,None,{"event":"login"})]; x[0]["sequence"]=True\n        self.assertEqual(detect_omissions(x,[1]).code,"omission_or_order_mismatch")\n    def test_invalid_expected(self):
        self.assertEqual(detect_omissions([], [True]).code,"expected_sequence_invalid")

class Privacy(unittest.TestCase):
    def test_default(self): self.assertTrue(validate_cookie_free_headers(COOKIELESS_HEADERS).ok)
    def test_set_cookie(self):
        self.assertEqual(validate_cookie_free_headers({**COOKIELESS_HEADERS,"Set-Cookie":"sid=x"}).code,"cookie_header_present")
    def test_cookie(self):
        self.assertEqual(validate_cookie_free_headers({**COOKIELESS_HEADERS,"Cookie":"sid=x"}).code,"cookie_header_present")
    def test_cache(self):
        h={k:v for k,v in COOKIELESS_HEADERS.items() if k.lower()!="cache-control"}
        self.assertEqual(validate_cookie_free_headers(h).code,"cache_policy_missing")

class AgeGate(unittest.TestCase):
    def test_pass(self): self.assertTrue(age_gate(age_threshold=18,age_over_threshold=True,evidence_id="proof-1",verified=True).ok)
    def test_no_evidence(self):
        self.assertEqual(age_gate(age_threshold=18,age_over_threshold=True,evidence_id=None,verified=True).code,"age_evidence_missing")
    def test_unverified(self):
        self.assertEqual(age_gate(age_threshold=18,age_over_threshold=True,evidence_id="proof",verified=False).code,"age_unverified_or_under_threshold")
    def test_under(self): self.assertFalse(age_gate(age_threshold=18,age_over_threshold=False,evidence_id="proof",verified=True).ok)
    def test_unknown(self): self.assertFalse(age_gate(age_threshold=18,age_over_threshold=None,evidence_id="proof",verified=True).ok)
    def test_bad_policy(self):
        self.assertEqual(age_gate(age_threshold=True,age_over_threshold=True,evidence_id="proof",verified=True).code,"policy_invalid")

if __name__ == "__main__": unittest.main()
