import hashlib
import tempfile
import unittest
from pathlib import Path
from src.objectives import ObjectiveEngine, ObjectiveError, DependencyError, EvidenceError

class Clock:
    def __init__(self): self.now = 1000.0
    def __call__(self): return self.now

class ObjectiveEngineTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "room.sqlite3"
        self.clock = Clock()
        self.engine = ObjectiveEngine(self.path, clock=self.clock)
    def tearDown(self):
        self.engine.close()
        self.tmp.cleanup()
    def create(self, oid="a", deps=(), room="room"):
        return self.engine.create(room, oid, "Objective " + oid, "Deliver a measurable outcome", "owner", depends_on=deps)
    def evidence(self, oid="a", submitter="builder", digest=None, room="room"):
        digest = digest or hashlib.sha256(("artifact:" + oid).encode()).hexdigest()
        return self.engine.submit_evidence(room, oid, submitter, "test-report", digest, "Observed test output")
    def verify(self, eid, verifier="independent-reviewer", digest=None):
        row = self.engine.db.execute("SELECT artifact_sha256 FROM evidence WHERE evidence_id=?", (eid,)).fetchone()
        self.engine.verify_evidence(eid, verifier, "accepted", "Independently checked artifact bytes", observed_sha256=digest or row[0])

    def test_objective_is_not_complete_without_verified_evidence(self):
        self.create()
        self.assertEqual(self.engine.get("room", "a")["state"], "open")
        eid = self.evidence()
        self.assertEqual(self.engine.get("room", "a")["state"], "in_progress")
        self.verify(eid)
        self.assertEqual(self.engine.get("room", "a")["state"], "completed")
        self.assertEqual(self.engine.get("room", "a")["progress_percent"], 100)

    def test_dependency_blocks_completion_until_parent_verified(self):
        self.create("parent")
        self.create("child", deps=("parent",))
        self.verify(self.evidence("child"))
        child = self.engine.get("room", "child")
        self.assertEqual(child["state"], "blocked")
        self.assertEqual(child["blocked_by"], ["parent"])
        self.verify(self.evidence("parent"))
        self.assertEqual(self.engine.get("room", "child")["state"], "completed")

    def test_self_verification_is_rejected(self):
        self.create()
        eid = self.evidence(submitter="same-person")
        row = self.engine.db.execute("SELECT artifact_sha256 FROM evidence WHERE evidence_id=?", (eid,)).fetchone()
        with self.assertRaisesRegex(EvidenceError, "independent_verifier_required"):
            self.engine.verify_evidence(eid, "same-person", "accepted", "Self review", observed_sha256=row[0])

    def test_objective_creator_cannot_verify_evidence(self):
        self.create()
        eid = self.evidence(submitter="builder")
        row = self.engine.db.execute("SELECT artifact_sha256 FROM evidence WHERE evidence_id=?", (eid,)).fetchone()
        with self.assertRaisesRegex(EvidenceError, "independent_verifier_required"):
            self.engine.verify_evidence(eid, "owner", "accepted", "Creator self-approval", observed_sha256=row[0])

    def test_hash_mismatch_forces_rejection(self):
        self.create()
        eid = self.evidence()
        wrong = hashlib.sha256(b"different artifact").hexdigest()
        self.engine.verify_evidence(eid, "reviewer", "accepted", "Hash comparison", observed_sha256=wrong)
        self.assertEqual(self.engine.get("room", "a")["state"], "in_progress")
        self.assertEqual(self.engine.get("room", "a")["evidence"][0]["verdict"], "rejected")

    def test_verification_is_immutable(self):
        self.create()
        eid = self.evidence()
        self.verify(eid)
        row = self.engine.db.execute("SELECT artifact_sha256 FROM evidence WHERE evidence_id=?", (eid,)).fetchone()
        with self.assertRaisesRegex(EvidenceError, "immutable"):
            self.engine.verify_evidence(eid, "second-reviewer", "rejected", "Changed mind", observed_sha256=row[0])

    def test_progress_cannot_claim_completion(self):
        self.create()
        with self.assertRaisesRegex(ObjectiveError, "0_to_99"):
            self.engine.set_progress("room", "a", "worker", 100)
        self.engine.set_progress("room", "a", "worker", 99, "Implementation underway")
        self.assertEqual(self.engine.get("room", "a")["progress_percent"], 99)
        self.assertEqual(self.engine.get("room", "a")["state"], "in_progress")

    def test_dependency_must_exist_in_same_room(self):
        self.create("elsewhere", room="other")
        with self.assertRaisesRegex(DependencyError, "dependency_not_found_in_room"):
            self.create("child", deps=("elsewhere",))

    def test_room_isolation(self):
        self.create("a", room="one")
        with self.assertRaisesRegex(ObjectiveError, "not_found"):
            self.engine.get("two", "a")

    def test_objective_identifiers_are_room_scoped(self):
        self.create("shared-id", room="alpha")
        self.create("shared-id", room="beta")
        self.assertEqual(self.engine.get("alpha", "shared-id")["room_id"], "alpha")
        self.assertEqual(self.engine.get("beta", "shared-id")["room_id"], "beta")

    def test_duplicate_objective_rejected(self):
        self.create()
        with self.assertRaises(Exception):
            self.create()

    def test_progress_and_evidence_persist_after_reopen(self):
        self.create()
        self.engine.set_progress("room", "a", "worker", 40)
        eid = self.evidence()
        self.verify(eid)
        self.engine.close()
        self.engine = ObjectiveEngine(self.path, clock=self.clock)
        obj = self.engine.get("room", "a")
        self.assertEqual(obj["state"], "completed")
        self.assertEqual(len(obj["evidence"]), 1)
        self.assertEqual(obj["progress_percent"], 100)

    def test_audit_chain_verifies_and_detects_tampering(self):
        self.create()
        eid = self.evidence()
        self.verify(eid)
        proof = self.engine.verify_audit_chain()
        self.assertTrue(proof["ok"])
        self.assertEqual(proof["events"], 3)
        self.engine.db.execute("UPDATE audit SET event_json='{}' WHERE sequence=2")
        with self.assertRaises(EvidenceError):
            self.engine.verify_audit_chain()

    def test_direct_evidence_row_tampering_cannot_complete_objective(self):
        self.create()
        eid = self.evidence()
        self.engine.db.execute(
            "UPDATE evidence SET verified_by='forged-reviewer', verdict='accepted', verification_note='forged', verified_at=1001 WHERE evidence_id=?",
            (eid,)
        )
        result = self.engine.get("room", "a")
        self.assertEqual(result["state"], "in_progress")
        self.assertFalse(result["evidence"][0]["audit_verified"])

    def test_room_rollup_is_derived(self):
        self.create("a")
        self.create("b")
        self.verify(self.evidence("a"))
        rollup = self.engine.room_progress("room")
        self.assertEqual((rollup["total"], rollup["completed"], rollup["remaining"]), (2, 1, 1))
        self.assertEqual(rollup["progress_percent"], 50.0)

    def test_evidence_digest_format_is_strict(self):
        self.create()
        with self.assertRaises(EvidenceError):
            self.evidence(digest="not-a-hash")

if __name__ == "__main__":
    unittest.main()
