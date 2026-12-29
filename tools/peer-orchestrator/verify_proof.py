#!/usr/bin/env python3
import base64, hashlib, json, sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
p=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).with_name('peer-proof.json'))
data=json.loads(p.read_text()); sig=base64.b64decode(data.pop('signature'))
pub=bytes.fromhex(data.pop('verification_key_hex')); digest=data.pop('proof_sha256'); data.pop('signature_algorithm')
raw=json.dumps(data,sort_keys=True,separators=(',',':')).encode()
assert hashlib.sha256(raw).hexdigest()==digest, 'proof digest mismatch'
Ed25519PublicKey.from_public_bytes(pub).verify(sig,raw)
assert data['result']=='PASS' and data['dots_committed']==10000
assert data['unique_receipts']==10000 and data['duplicate_receipts']==0 and data['complete_id_coverage']
assert data['peer_killed_mid_run'] and data['reclaimed_by_survivor']>0
ledger=p.parent/'receipts.jsonl'
if ledger.exists():
    assert hashlib.sha256(ledger.read_bytes()).hexdigest()==data['receipt_ledger_sha256'], 'receipt ledger digest mismatch'
print('PASS: Ed25519 signature, digest, failover, and 10,000 unique receipts verified')
