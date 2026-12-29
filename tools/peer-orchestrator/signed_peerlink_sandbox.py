#!/usr/bin/env python3
import base64, hashlib, json, secrets, socket, sqlite3, subprocess, sys, tempfile, time
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives import serialization
N=10000

def pubraw(k): return k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
def canon(v): return json.dumps(v, sort_keys=True, separators=(',', ':')).encode()
def packet(k, peer, nonce, epoch):
    body={'peer_id':peer,'nonce':nonce,'epoch':epoch,'protocol':'heavenzfire-peerlink-v1'}
    return {'body':body,'signature':base64.b64encode(k.sign(canon(body))).decode()}
def verify(envelope, trusted, used):
    if not isinstance(envelope,dict) or set(envelope)!={'body','signature'}: return False,'unsigned_or_malformed'
    b=envelope['body']
    if not isinstance(b,dict) or set(b)!={'peer_id','nonce','epoch','protocol'}: return False,'malformed_body'
    peer,nonce,epoch=b['peer_id'],b['nonce'],b['epoch']
    if not isinstance(nonce,str) or len(nonce)<32: return False,'nonce_invalid'
    if nonce in used: return False,'replay'
    active=trusted.get(peer)
    if not active or epoch!=active[0]: return False,'key_epoch_invalid'
    try: Ed25519PublicKey.from_public_bytes(active[1]).verify(base64.b64decode(envelope['signature'],validate=True),canon(b))
    except Exception: return False,'signature_invalid'
    used.add(nonce); return True,'accepted'

def peer_server(db, port_file, pubkey, epoch, nonce, ready):
    with socket.socket() as s:
        s.bind(('127.0.0.1',0)); s.listen(1); Path(port_file).write_text(str(s.getsockname()[1]))
        conn,_=s.accept()
        with conn:
            data=b''
            while not data.endswith(b'\\n'):
                part=conn.recv(65536)
                if not part: break
                data+=part
            env=json.loads(data); body=env.get('body',{}); ok=False
            try:
                Ed25519PublicKey.from_public_bytes(bytes.fromhex(pubkey)).verify(base64.b64decode(env['signature'],validate=True),canon(body))
                ok=(body.get('peer_id')=='coordinator' and body.get('nonce')==nonce and body.get('epoch')==epoch)
            except Exception: pass
            conn.sendall((json.dumps({'accepted':ok})+'\\n').encode())
            if not ok: return
        Path(ready).write_text('authenticated')
        for dot in range(5000,10000):
            time.sleep(.001)
            c=sqlite3.connect(db,timeout=30); c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'peer')); c.commit(); c.close()

def main():
  with tempfile.TemporaryDirectory(prefix='hf-peerlink-proof-') as td:
    root=Path(td); db=str(root/'receipts.sqlite3'); portf=str(root/'port'); ready=str(root/'ready')
    c=sqlite3.connect(db); c.execute('PRAGMA journal_mode=WAL'); c.execute('PRAGMA synchronous=FULL'); c.execute('CREATE TABLE receipts(dot_id INTEGER PRIMARY KEY,owner TEXT NOT NULL)'); c.commit(); c.close()
    old=Ed25519PrivateKey.generate(); new=Ed25519PrivateKey.generate()
    trusted={'peer-a':(1,pubraw(old))}; used=set(); n=secrets.token_urlsafe(32); good=packet(old,'peer-a',n,1)
    assert verify({'body':good['body']},trusted,used)==(False,'unsigned_or_malformed')
    assert verify(good,trusted,used)==(True,'accepted')
    assert verify(good,trusted,used)==(False,'replay')
    trusted['peer-a']=(2,pubraw(new))
    assert verify(packet(old,'peer-a',secrets.token_urlsafe(32),1),trusted,used)==(False,'key_epoch_invalid')
    assert verify(packet(new,'peer-a',secrets.token_urlsafe(32),2),trusted,used)==(True,'accepted')
    signer=Ed25519PrivateKey.generate(); peer_nonce=secrets.token_urlsafe(32); epoch=1
    proc=subprocess.Popen([sys.executable,__file__,'--peer',db,portf,pubraw(signer).hex(),str(epoch),peer_nonce,ready],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    deadline=time.time()+10
    while not Path(portf).exists() and time.time()<deadline: time.sleep(.01)
    if not Path(portf).exists(): raise RuntimeError('peer socket did not start')
    body={'peer_id':'coordinator','nonce':peer_nonce,'epoch':epoch,'protocol':'heavenzfire-peerlink-v1'}
    env={'body':body,'signature':base64.b64encode(signer.sign(canon(body))).decode()}
    with socket.create_connection(('127.0.0.1',int(Path(portf).read_text())),timeout=5) as s:
      s.sendall(canon(env)+b'\\n'); reply=json.loads(s.makefile('rb').readline())
    assert reply.get('accepted') is True
    started=time.perf_counter_ns()
    for dot in range(5000):
      c=sqlite3.connect(db,timeout=30); c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'coordinator')); c.commit(); c.close()
    deadline=time.time()+15; before=0
    while time.time()<deadline:
      c=sqlite3.connect(db); before=c.execute("SELECT COUNT(*) FROM receipts WHERE owner='peer'").fetchone()[0]; c.close()
      if before>=450: break
      time.sleep(.005)
    if before<450: raise RuntimeError('peer did not reach failover checkpoint')
    proc.kill(); proc.wait(timeout=5)
    c=sqlite3.connect(db); reclaimed=0
    for dot in range(5000,10000): reclaimed+=c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner) VALUES(?,?)',(dot,'coordinator-failover')).rowcount
    c.commit(); rows=c.execute('SELECT dot_id,owner FROM receipts ORDER BY dot_id').fetchall()
    count=c.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]; unique=c.execute('SELECT COUNT(DISTINCT dot_id) FROM receipts').fetchone()[0]; c.close()
    elapsed=(time.perf_counter_ns()-started)/1e9
    ledger=''.join(json.dumps({'dot_id':i,'owner':o},sort_keys=True)+'\\n' for i,o in rows).encode()
    proof={'schema':'heavenzfire.peerlink-signed-failover-proof.v1','result':'PASS' if count==N and unique==N and [r[0] for r in rows]==list(range(N)) and reclaimed>0 and proc.returncode<0 and reply.get('accepted') else 'HOLD',
      'protocol_signature':'Ed25519','tcp_peer_handshake_signed':True,'unsigned_rejected':True,'replay_rejected':True,'rotated_epoch':2,'old_key_rejected_after_rotation':True,
      'dots_requested':N,'dots_committed':count,'unique_receipts':unique,'duplicate_receipts':count-unique,'peer_process_pid':proc.pid,'peer_killed_mid_run':proc.returncode<0,
      'peer_commits_before_kill':before,'survivor_reclaimed':reclaimed,'receipt_ledger_sha256':hashlib.sha256(ledger).hexdigest(),
      'elapsed_seconds':round(elapsed,6),'inference':0,'model_pulls':0,'external_network_calls':0,'secrets_persisted':0,'spend_usd':0}
    proof_signer=Ed25519PrivateKey.generate(); unsigned=canon(proof); proof['proof_sha256']=hashlib.sha256(unsigned).hexdigest()
    proof['verification_key_hex']=pubraw(proof_signer).hex(); proof['signature']=base64.b64encode(proof_signer.sign(unsigned)).decode()
    out=Path(__file__).with_name('peerlink-signed-proof.json'); out.write_text(json.dumps(proof,indent=2,sort_keys=True)+'\\n')
    print(json.dumps(proof,indent=2,sort_keys=True))
    if proof['result']!='PASS': raise SystemExit(2)

if __name__=='__main__':
 if len(sys.argv)>1 and sys.argv[1]=='--peer':
  _,_,db,portf,pub,epoch,nonce,ready=sys.argv; peer_server(db,portf,pub,int(epoch),nonce,ready)
 else: main()
