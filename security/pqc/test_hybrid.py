import unittest

from hybrid import combine_hybrid_secrets, hybrid_sign, hybrid_verify


class FakeSigner:
    def sign(self, private_key, message):
        return private_key + b":" + message

    def verify(self, public_key, message, signature):
        return signature == public_key + b":" + message


class HybridTests(unittest.TestCase):
    def test_both_secrets_required(self):
        with self.assertRaises(ValueError):
            combine_hybrid_secrets(b"classical", b"", transcript_hash=b"t")

    def test_both_secrets_contribute(self):
        args = dict(transcript_hash=b"transcript")
        baseline = combine_hybrid_secrets(b"classical", b"pq", **args)
        self.assertNotEqual(baseline, combine_hybrid_secrets(b"changed", b"pq", **args))
        self.assertNotEqual(baseline, combine_hybrid_secrets(b"classical", b"changed", **args))
        self.assertNotEqual(
            baseline,
            combine_hybrid_secrets(b"classical", b"pq", transcript_hash=b"other"),
        )

    def test_dual_signature_requires_both(self):
        pq = FakeSigner()
        classical = FakeSigner()
        signature = hybrid_sign(pq, classical, b"pq-key", b"class-key", b"payload", context="test")
        self.assertTrue(hybrid_verify(pq, classical, b"pq-key", b"class-key", b"payload", signature, context="test"))
        altered = type(signature)(1, signature.profile, signature.pq_signature, b"")
        self.assertFalse(hybrid_verify(pq, classical, b"pq-key", b"class-key", b"payload", altered, context="test"))

    def test_signature_context_is_bound(self):
        pq = FakeSigner()
        classical = FakeSigner()
        signature = hybrid_sign(pq, classical, b"pq-key", b"class-key", b"payload", context="one")
        self.assertFalse(hybrid_verify(pq, classical, b"pq-key", b"class-key", b"payload", signature, context="two"))


if __name__ == "__main__":
    unittest.main()
