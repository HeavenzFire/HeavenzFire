import base64, json, unittest, hashlib
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
class ProofTests(unittest.TestCase):
    def test_signed_proof_and_tamper_detection(self):
        proof=json.loads(Path(__file__).with_name('peer-proof.json').read_text())
        sig=base64.b64decode(proof['signature']); pub=bytes.fromhex(proof['verification_key_hex'])
        unsigned={k:v for k,v in proof.items() if k not in ('signature','verification_key_hex','proof_sha256','signature_algorithm')}
        raw=json.dumps(unsigned,sort_keys=True,separators=(',',':')).encode()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),proof['proof_sha256'])
        Ed25519PublicKey.from_public_bytes(pub).verify(sig,raw)
        unsigned['dots_committed']-=1
        with self.assertRaises(Exception):
            Ed25519PublicKey.from_public_bytes(pub).verify(sig,json.dumps(unsigned,sort_keys=True,separators=(',',':')).encode())
    def test_failover_contract(self):
        p=json.loads(Path(__file__).with_name('peer-proof.json').read_text())
        self.assertEqual(p['dots_requested'],10000); self.assertEqual(p['dots_committed'],10000)
        self.assertEqual(p['unique_receipts'],10000); self.assertEqual(p['duplicate_receipts'],0)
        self.assertTrue(p['peer_killed_mid_run']); self.assertGreater(p['reclaimed_by_survivor'],0)
        self.assertGreater(p['peer_heartbeats_received'],0); self.assertGreaterEqual(p['lease_expiry_wait_seconds'],0.5)
        self.assertEqual(p['inference'],0); self.assertEqual(p['model_pulls'],0); self.assertEqual(p['external_network_calls'],0)
if __name__=='__main__': unittest.main()
