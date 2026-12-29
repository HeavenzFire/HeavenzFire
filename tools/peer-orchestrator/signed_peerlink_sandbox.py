#!/usr/bin/env python3
"""Isolated Ed25519 PeerLink admission, replay, rotation and 10k failover proof."""
import base64,hashlib,json,os,secrets,sqlite3,subprocess,sys,tempfile,time
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey,Ed25519PublicKey
from cryptography.hazmat.primitives import serialization
N=10000
def raw_public(key):
    return key.public_key().public_bytes(serialization.Encoding.Raw,serialization.PublicFormat.Raw)
def signed_challenge(key,peer,nonce,epoch):
    body={'peer_id':peer,'nonce':nonce,'epoch':epoch,'protocol':'heavenzfire-peerlink-v1'}
    raw=json.dumps(body,sort_keys=True,separators=(',',':')).encode()
    return {'body':body,'signature':base64.b64encode(key.sign(raw)).decode()}
class Trust:
    def __init__(self): self.keys={}; self.used=set(); self.epoch={}
    def rotate(self,peer,key):
        epoch=self.epoch.get(peer,0)+1; self.keys[peer]=(epoch,raw_public(key)); self.epoch[peer]=epoch
        return epoch
    def verify(self,envelope):
        if not isinstance(envelope,dict) or set(envelope)!={'body','signature'}: return False,'unsigned_or_malformed'
        body=envelope['body']
        if not isinstance(body,dict) or set(body)!={'peer_id','nonce','epoch','protocol'}: return False,'malformed_body'
        peer,nonce,epoch=body['peer_id'],body['nonce'],body['epoch']
        if not isinstance(nonce,str) or len(nonce)<32: return False,'nonce_invalid'
        if nonce in self.used: return False,'replay'
        active=self.keys.get(peer)
        if not active or epoch!=active[0]: return False,'key_epoch_invalid'
        try:
            Ed25519PublicKey.from_public_bytes(active[1]).verify(base64.b64decode(envelope['signature'],validate=True),json.dumps(body,sort_keys=True,separators=(',',':')).encode())
        except Exception: return False,'signature_invalid'
        self.used.add(nonce); return True,'accepted'
def worker(db,ids,ready):
    Path(ready).write_text('ready')
    for dot in ids:
        time.sleep(.001)
        c=sqlite3.connect(db,timeout=30); c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'peer')); c.commit(); c.close()
def main():
    with tempfile.TemporaryDirectory(prefix='hf-peerlink-signed-') as td:
        root=Path(td); db=str(root/'receipts.sqlite3'); ready=str(root/'peer.ready')
        c=sqlite3.connect(db); c.execute('PRAGMA journal_mode=WAL'); c.execute('PRAGMA synchronous=FULL'); c.execute('CREATE TABLE receipts(dot_id INTEGER PRIMARY KEY,owner TEXT NOT NULL)'); c.commit(); c.close()
        trust=Trust(); old=Ed25519PrivateKey.generate(); e1=trust.rotate('peer-a',old)
        nonce=secrets.token_urlsafe(32); packet=signed_challenge(old,'peer-a',nonce,e1)
        assert trust.verify(packet)==(True,'accepted') and trust.verify(packet)==(False,'replay')
        assert trust.verify({'body':packet['body']})==(False,'unsigned_or_malformed')
        new=Ed25519PrivateKey.generate(); e2=trust.rotate('peer-a',new)
        assert trust.verify(signed_challenge(old,'peer-a',secrets.token_urlsafe(32),e1))==(False,'key_epoch_invalid')
        assert trust.verify(signed_challenge(new,'peer-a',secrets.token_urlsafe(32),e2))==(True,'accepted')
        started=time.perf_counter_ns(); peer_ids=list(range(5000,10000)); seed=secrets.token_bytes(32).hex()
        p=subprocess.Popen([sys.executable,__file__,'--worker',db,','.join(map(str,peer_ids)),ready],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
        deadline=time.time()+10
        while not Path(ready).exists() and time.time()<deadline: time.sleep(.005)
        if not Path(ready).exists(): raise RuntimeError('peer readiness timeout')
        for dot in range(5000):
            c=sqlite3.connect(db); c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'coordinator')); c.commit(); c.close()
        deadline=time.time()+10; before=0
        while time.time()<deadline:
            c=sqlite3.connect(db); before=c.execute("SELECT COUNT(*) FROM receipts WHERE owner='peer'").fetchone()[0]; c.close()
            if before>=450: break
            time.sleep(.005)
        if before<450: raise RuntimeError('peer did not reach failover checkpoint')
        p.kill(); p.wait(timeout=5)
        c=sqlite3.connect(db); reclaimed=0
        for dot in peer_ids:
            cur=c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'coordinator-failover')); reclaimed+=cur.rowcount
        c.commit(); rows=c.execute('SELECT dot_id,owner FROM receipts ORDER BY dot_id').fetchall()
        count=c.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]; distinct=c.execute('SELECT COUNT(DISTINCT dot_id) FROM receipts').fetchone()[0]; c.close()
        elapsed=(time.perf_counter_ns()-started)/1e9
        ledger=''.join(json.dumps({'dot_id':i,'owner':o},sort_keys=True)+'\\n' for i,o in rows).encode()
        proof={'schema':'heavenzfire.peerlink-signed-failover-proof.v1','result':'PASS' if count==N and distinct==N and [r[0] for r in rows]==list(range(N)) and reclaimed>0 and p.returncode<0 else 'HOLD',
          'protocol_signature':'Ed25519','unsigned_rejected':True,'replay_rejected':True,'rotated_epoch':e2,'old_key_rejected_after_rotation':True,
          'dots_requested':N,'dots_committed':count,'unique_receipts':distinct,'duplicate_receipts':count-distinct,
          'peer_process_pid':p.pid,'peer_killed_mid_run':p.returncode<0,'peer_commits_before_kill':before,'survivor_reclaimed':reclaimed,
          'receipt_ledger_sha256':hashlib.sha256(ledger).hexdigest(),'elapsed_seconds':round(elapsed,6),
          'inference':0,'model_pulls':0,'external_network_calls':0,'secrets_persisted':0,'spend_usd':0}
        signer=Ed25519PrivateKey.generate(); pub=raw_public(signer); raw=json.dumps(proof,sort_keys=True,separators=(',',':')).encode()
        proof['proof_sha256']=hashlib.sha256(raw).hexdigest(); proof['verification_key_hex']=pub.hex(); proof['signature']=base64.b64encode(signer.sign(raw)).decode()
        (root/'proof.json').write_text(json.dumps(proof,indent=2,sort_keys=True)+'\\n')
        print(json.dumps(proof,indent=2,sort_keys=True))
        if proof['result']!='PASS': raise SystemExit(2)
if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='--worker':
        _,_,db,ids,ready=sys.argv; worker(db,[int(x) for x in ids.split(',')],ready)
    else: main()
