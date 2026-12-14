import unittest
from consensus_reference import (
    Certificate, Decision, Gate, Member, Status, Vote,
    form_certificate, quorum_intersection, quorum_size, verify_certificate
)


def committee(n=4):
    return [Member(f"v{i}", f"root{i}") for i in range(n)]


def votes(ms, phase, digest="a"*64, epoch=1, height=7, round_=0):
    return [Vote(m.validator_id, m.root_identity, phase, digest,
                 epoch, height, round_) for m in ms]


class TestConsensus(unittest.TestCase):
    def cert(self, ms, phase):
        return form_certificate(votes(ms[:3], phase), ms, phase,
                                "a"*64, 1, 7, 0)

    def test_quorum_profiles(self):
        self.assertEqual([quorum_size(n) for n in (4, 7, 10, 13)], [3, 5, 7, 9])
        with self.assertRaises(ValueError):
            quorum_size(11)

    def test_quorum_intersection_exceeds_fault_bound(self):
        for n in (4, 7, 13, 16):
            f = (n-1)//3
            self.assertGreater(quorum_intersection(n), f)

    def test_duplicate_votes_do_not_count_twice(self):
        ms = committee()
        self.assertIsNone(form_certificate(votes(ms[:1], "PREPARE")*9, ms,
            "PREPARE", "a"*64, 1, 7, 0))

    def test_shared_root_descendants_count_once(self):
        ms = [Member("a","same"), Member("b","same"),
              Member("c","other"), Member("d","other")]
        self.assertIsNone(form_certificate(votes(ms,"PREPARE"), ms,
            "PREPARE", "a"*64, 1, 7, 0))

    def test_invalid_signature_not_counted(self):
        ms = committee()
        vs = votes(ms[:3], "PREPARE")
        v = vs[0]
        vs[0] = Vote(v.validator_id,v.root_identity,v.phase,v.digest,
                     v.epoch,v.height,v.round,False)
        self.assertIsNone(form_certificate(vs,ms,"PREPARE","a"*64,1,7,0))

    def test_stale_epoch_certificate_rejected(self):
        ms = committee()
        c = Certificate("PREPARE","a"*64,2,7,0,("v0","v1","v2"))
        self.assertFalse(verify_certificate(c,ms,"PREPARE","a"*64,1,7,0))

    def test_open_commit_needs_both_qcs(self):
        ms = committee()
        d = Decision("a"*64,Gate.OPEN)
        self.assertTrue(d.commit(self.cert(ms,"PREPARE"),self.cert(ms,"COMMIT"),
                                 ms,1,7,0))
        self.assertEqual(d.status,Status.COMMITTED)

    def test_protected_holds_without_approval(self):
        ms = committee()
        d = Decision("a"*64,Gate.PROTECTED)
        self.assertFalse(d.commit(self.cert(ms,"PREPARE"),self.cert(ms,"COMMIT"),
                                  ms,1,7,0))
        self.assertEqual(d.status,Status.HOLD)

    def test_zach_veto_blocks_unanimous_qcs(self):
        ms = committee()
        d = Decision("a"*64,Gate.PROTECTED)
        d.veto("a"*64)
        self.assertFalse(d.commit(
            form_certificate(votes(ms,"PREPARE"),ms,"PREPARE","a"*64,1,7,0),
            form_certificate(votes(ms,"COMMIT"),ms,"COMMIT","a"*64,1,7,0),
            ms,1,7,0))
        self.assertFalse(d.execution_authorized(True))
        self.assertEqual(d.status,Status.VETOED)

    def test_approval_is_digest_bound(self):
        d = Decision("a"*64,Gate.PROTECTED)
        d.approve("b"*64)
        self.assertIsNone(d.approved_digest)

    def test_challenge_blocks_commit(self):
        ms = committee()
        d = Decision("a"*64,Gate.OPEN)
        d.challenge()
        self.assertFalse(d.commit(self.cert(ms,"PREPARE"),self.cert(ms,"COMMIT"),
                                  ms,1,7,0))

    def test_execution_requires_separate_capability(self):
        ms = committee()
        d = Decision("a"*64,Gate.OPEN)
        self.assertTrue(d.commit(self.cert(ms,"PREPARE"),self.cert(ms,"COMMIT"),
                                 ms,1,7,0))
        self.assertFalse(d.execution_authorized(False))
        self.assertTrue(d.execution_authorized(True))


if __name__ == "__main__":
    unittest.main()
