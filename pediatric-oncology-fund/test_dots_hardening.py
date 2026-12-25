import json, sqlite3, subprocess, sys, tempfile, threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
import unittest
from dots_hardening import (
    DurableHashChainLedger, GENESIS, SWITCHES, CONFIG_SCHEMA, BINDING_FIELDS,
    validate_request_schema, contains_phi, authenticate_signed_approvals,
    sign_approval, validate_fail_closed_config,
)
from sqlite_nonce_store import SQLiteNonceStore, NonceClaim
from dots_request_controls import detect_prohibited_data

NOW=datetime(2026,12,24,12,0,tzinfo=timezone.utc)
KEYS={"approver-a":b"A"*32,"approver-b":b"B"*32}
EXPECTED_SCOPE={"payee_id":"synthetic-payee","amount_minor":100,"currency":"USD",
                "purpose":"synthetic-test","funding_restriction":"synthetic-only","evidence_digest":"a"*64}
def approvals():
    result=[]
    for subject,role,nonce in (("approver-a","sponsor_finance_approver","n-a"),
                               ("approver-b","sponsor_program_approver","n-b")):
        a={"subject_id":subject,"role":role,"nonce":nonce,
           "expires_at":(NOW+timedelta(hours=1)).isoformat(),
           **EXPECTED_SCOPE}
        a["signature"]=sign_approval(a,KEYS[subject]); result.append(a)
    return result

class HardeningTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.db=Path(self.tmp.name)/"ledger.sqlite3"
        self.ledger=DurableHashChainLedger(self.db)
        self.nonces=SQLiteNonceStore(Path(self.tmp.name)/"nonces.sqlite3")
    def tearDown(self): self.tmp.cleanup()
    def event(self,n=1):
        return {"decision_id":f"synthetic-{n}","policy_version":"test","status":"ABSTAIN",
                "reason_codes":["SYNTHETIC"],"payload_sha256":"a"*64,
                "evidence_manifest_sha256":None,"actor_pseudonymous_ref":"actor-test",
                "timestamp_utc":NOW.isoformat()}
    def auth(self,a,**kwargs):
        return authenticate_signed_approvals(a,keys_by_subject=KEYS,now=NOW,
                    nonce_store=kwargs.pop("nonce_store",self.nonces),
                    expected_binding=kwargs.pop("expected_binding",EXPECTED_SCOPE),**kwargs)
    # A1 durable append-only, restart, tamper detection and nonzero CLI
    def test_a1_append_survives_reopen_and_verifies(self):
        self.ledger.append(self.event())
        reopened=DurableHashChainLedger(self.db)
        self.assertTrue(reopened.verify()["valid"])
        self.assertEqual(reopened.verify()["events"],1)
        proc=subprocess.run([sys.executable,str(Path(__file__).with_name("dots_hardening.py")),
                             "verify","--ledger",str(self.db)],capture_output=True,text=True)
        self.assertEqual(proc.returncode,0,proc.stdout+proc.stderr)
    def test_a1_verify_missing_ledger_exits_nonzero_without_creating_file(self):
        missing=Path(self.tmp.name)/"missing.sqlite3"
        proc=subprocess.run([sys.executable,str(Path(__file__).with_name("dots_hardening.py")),
                             "verify","--ledger",str(missing)],capture_output=True,text=True)
        self.assertNotEqual(proc.returncode,0)
        self.assertFalse(missing.exists())
    def test_a1_update_delete_are_rejected(self):
        self.ledger.append(self.event())
        with sqlite3.connect(self.db) as db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("UPDATE ledger_events SET event_json='{}'")
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("DELETE FROM ledger_events")
    def test_a1_tamper_makes_verify_and_cli_nonzero(self):
        self.ledger.append(self.event())
        with sqlite3.connect(self.db) as db:
            db.execute("DROP TRIGGER no_ledger_update")
            db.execute("UPDATE ledger_events SET event_json='{}'")
        self.assertFalse(self.ledger.verify()["valid"])
        proc=subprocess.run([sys.executable,str(Path(__file__).with_name("dots_hardening.py")),
                             "verify","--ledger",str(self.db)],capture_output=True,text=True)
        self.assertNotEqual(proc.returncode,0)
    def test_a1_phi_never_enters_event(self):
        bad=self.event(); bad["actor_pseudonymous_ref"]="Synthetic 000-00-0000"
        with self.assertRaises(ValueError): self.ledger.append(bad)
        bad=self.event(2); bad["actor_pseudonymous_ref"]=b"synthetic 000-00-0000"
        with self.assertRaises(ValueError): self.ledger.append(bad)
    # A2 signed identities, expiry, revocation, replay and identity collision
    def test_a2_two_distinct_signed_approvers_pass_and_replay_denies(self):
        a=approvals()
        self.assertEqual(self.auth(a)[0],1)
        self.assertEqual(self.auth(a)[0],-1)
    def test_a2_expired_and_revoked_approvals_fail_closed(self):
        a=approvals(); a[0]["expires_at"]=(NOW-timedelta(seconds=1)).isoformat()
        self.assertEqual(self.auth(a)[0],0)
        a=approvals()
        self.assertEqual(self.auth(a,revoked_subjects={"approver-a"})[0],-1)
    def test_a2_same_identity_twice_denies(self):
        a=approvals(); a[1]=dict(a[0])
        self.assertEqual(self.auth(a)[0],-1)
    def test_a2_approval_scope_must_match_both_signatures(self):
        a=approvals(); a[1]["amount_minor"]+=1
        a[1]["signature"]=sign_approval(a[1],KEYS["approver-b"])
        self.assertEqual(self.auth(a)[0],-1)
        fresh=SQLiteNonceStore(Path(self.tmp.name)/"scope-ok.sqlite3")
        self.assertEqual(self.auth(approvals(),nonce_store=fresh)[0],1)
    def test_a2_missing_expected_scope_abstains(self):
        self.assertEqual(authenticate_signed_approvals(approvals(),keys_by_subject=KEYS,now=NOW,
                         nonce_store=self.nonces)[0],0)
    def test_a2_invalid_signature_abstains(self):
        a=approvals(); a[0]["amount_minor"]=999
        self.assertEqual(self.auth(a)[0],0)
    # A3 allowlist, patterns, size cap and hash-only events
    def test_a3_unknown_fields_and_phi_patterns_rejected(self):
        self.assertFalse(validate_request_schema({"unknown":"x"})[0])
        for sample in ("000-00-0000","000000000","MRN: ABCDE12345","1990-01-01",
                       "account number: 123456789","person@example.invalid","(212) 555-0199"):
            self.assertTrue(contains_phi(sample),sample)
    def test_a3_phi_inside_evidence_bytes_is_screened(self):
        self.assertIn("SSN_PATTERN_DETECTED",
                      detect_prohibited_data({"evidence_manifest":[
                          {"content_bytes":b"synthetic fixture 000-00-0000"}]}))
    def test_a3_oversized_request_rejected(self):
        self.assertEqual(validate_request_schema({"fap":{"written_reason":"x"*300000}})[1],"REQUEST_TOO_LARGE")
    def test_a3_unknown_nested_fields_rejected(self):
        self.assertEqual(validate_request_schema({"fap":{"status":"DENIED","extra":"x"}})[1],"UNKNOWN_FAP_FIELD")
    # A6 exact switch set, no implicit ON, signed record still cannot activate this build
    def config(self):
        return {"schema":CONFIG_SCHEMA,"switches":{k:False for k in SWITCHES},"execution_authorized":False}
    def test_a6_all_switches_off_is_nonproduction_abstain(self):
        self.assertEqual(validate_fail_closed_config(self.config())[0],0)
    def test_a6_missing_unknown_and_on_switch_fail_closed(self):
        c=self.config(); del c["switches"][SWITCHES[0]]
        self.assertEqual(validate_fail_closed_config(c)[0],0)
        c=self.config(); c["switches"]["unexpected"]=False
        self.assertEqual(validate_fail_closed_config(c)[0],0)
        c=self.config(); c["switches"][SWITCHES[0]]=True
        self.assertEqual(validate_fail_closed_config(c)[0],-1)
    def test_a6_switch_on_requires_signed_record_but_still_denies_activation(self):
        c=self.config(); c["switches"][SWITCHES[0]]=True
        self.assertEqual(validate_fail_closed_config(c,lambda r:True)[0],-1)
        c["change_record"]={"signature":"synthetic"}
        self.assertEqual(validate_fail_closed_config(c,lambda r:True)[1],
                         ["ACTIVATION_PROHIBITED_IN_SYNTHETIC_ONLY_BUILD"])
    # A7 concurrency/race, storage failure, malformed envelopes
    def test_a7_concurrent_replay_race_only_one_claim_wins(self):
        nonce_db=Path(self.tmp.name)/"race.sqlite3"
        barrier=threading.Barrier(2); outcomes=[]
        def worker():
            store=SQLiteNonceStore(nonce_db); barrier.wait()
            try:
                store.consume_many([NonceClaim("race-nonce","scope",NOW+timedelta(minutes=1))],now=NOW)
                outcomes.append("PASS")
            except Exception: outcomes.append("DENY")
        ts=[threading.Thread(target=worker) for _ in range(2)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertCountEqual(outcomes,["PASS","DENY"])
    def test_a7_malformed_approval_and_nonce_store_failure_fail_closed(self):
        self.assertEqual(self.auth([{},{}])[0],-1)
        class Broken:
            def consume_many(self,*a,**k): raise OSError("synthetic")
        self.assertEqual(self.auth(approvals(),nonce_store=Broken())[0],0)
    def test_a7_ledger_failure_and_malformed_config_fail_closed(self):
        with self.assertRaises(ValueError): self.ledger.append({"status":"ABSTAIN","phi":"000-00-0000"})
        self.assertEqual(validate_fail_closed_config(None)[0],-1)
        self.assertEqual(validate_fail_closed_config({"schema":"unknown"})[0],0)

if __name__=="__main__": unittest.main()
