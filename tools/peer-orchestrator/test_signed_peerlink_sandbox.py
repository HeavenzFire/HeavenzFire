import base64,hashlib,json,unittest
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
class SignedPeerLinkTests(unittest.TestCase):
    def test_signed_failover_proof(self):
        p=json.loads(Path(__file__).with_name('peerlink-signed-proof.json').read_text())
        signature=base64.b64decode(p['signature']); public=bytes.fromhex(p['verification_key_hex'])
        unsigned={k:v for k,v in p.items() if k not in ('signature','verification_key_hex','proof_sha256')}
        raw=json.dumps(unsigned,sort_keys=True,separators=(',',':')).encode()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),p['proof_sha256'])
        Ed25519PublicKey.from_public_bytes(public).verify(signature,raw)
        self.assertEqual(p['result'],'PASS')
        self.assertEqual(p['dots_requested'],10000); self.assertEqual(p['dots_committed'],10000)
        self.assertEqual(p['unique_receipts'],10000); self.assertEqual(p['duplicate_receipts'],0)
        self.assertTrue(p['tcp_peer_handshake_signed']); self.assertTrue(p['peer_killed_mid_run'])
        self.assertGreater(p['survivor_reclaimed'],0); self.assertTrue(p['unsigned_rejected'])
        self.assertTrue(p['replay_rejected']); self.assertTrue(p['old_key_rejected_after_rotation'])
        self.assertEqual(p['inference'],0); self.assertEqual(p['model_pulls'],0)
        self.assertEqual(p['external_network_calls'],0); self.assertEqual(p['spend_usd'],0)
if __name__=='__main__': unittest.main()
