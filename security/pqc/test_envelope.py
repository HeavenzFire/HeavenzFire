import os
import unittest

from hybrid import HybridCiphertext, encode_envelope, decode_envelope


class EnvelopeParserTests(unittest.TestCase):
    def test_round_trip(self):
        item = HybridCiphertext(1, "X25519+ML-KEM-768", b"ciphertext", b"ephemeral-public")
        self.assertEqual(decode_envelope(encode_envelope(item)), item)

    def test_rejects_truncation_trailing_bytes_unknown_version_and_bad_magic(self):
        encoded = encode_envelope(HybridCiphertext(1, "X25519+ML-KEM-768", b"ct", b"pk"))
        for candidate in (encoded[:-1], encoded + b"x", b"BAD!" + encoded[4:], encoded[:4] + b"\x02" + encoded[5:]):
            with self.assertRaises(ValueError):
                decode_envelope(candidate)

    def test_random_parser_fuzz_inputs_fail_closed(self):
        for size in range(256):
            with self.assertRaises(ValueError):
                decode_envelope(os.urandom(size))

    def test_rejects_oversized_fields(self):
        with self.assertRaises(ValueError):
            encode_envelope(HybridCiphertext(1, "X25519+ML-KEM-768", b"x" * 8193, b"pk"))


if __name__ == "__main__":
    unittest.main()
