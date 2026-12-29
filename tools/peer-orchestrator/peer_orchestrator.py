#!/usr/bin/env python3
"""Two-process loopback peer failover proof; sandbox-only, no inference/network egress."""
import argparse, base64, hashlib, hmac, json, os, secrets, socket, sqlite3, subprocess, sys, threading, time
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
from pathlib import Path
ROOT = Path(__file__).resolve().parent
DB = ROOT / 'receipts.sqlite3'
PROOF = ROOT / 'peer-proof.json'
KEY = secrets.token_bytes(32)
N = 10_000
DELAY = 0.00025
def mac(key, payload):
    return hmac.new(key, payload, hashlib.sha256).hexdigest()
def db_init():
    c=sqlite3.connect(DB, timeout=30)
    c.execute('PRAGMA journal_mode=WAL')
    c.execute('PRAGMA synchronous=FULL')
    c.execute('CREATE TABLE IF NOT EXISTS receipts(dot_id INTEGER PRIMARY KEY, owner TEXT NOT NULL, committed_ns INTEGER NOT NULL)')
    c.commit(); c.close()
def commit_dot(dot_id, owner):
    c=sqlite3.connect(DB, timeout=30)
    cur=c.execute('INSERT OR IGNORE INTO receipts(dot_id,owner,committed_ns) VALUES(?,?,?)',(dot_id,owner,time.time_ns()))
    c.commit(); inserted=cur.rowcount == 1; c.close(); return inserted
def peer_main(port, key_hex, ready_path):
    key=bytes.fromhex(key_hex); s=socket.socket()
    for _ in range(100):
        try: s.connect(('127.0.0.1',port)); break
        except OSError: time.sleep(.02)
    else: raise RuntimeError('peer connect timeout')
    f=s.makefile('rwb', buffering=0)
    hello=json.loads(f.readline()); nonce=hello['nonce']
    f.write((json.dumps({'role':'peer','sig':mac(key,('peer|'+nonce).encode())})+'\n').encode())
    challenge=json.loads(f.readline())
    if not hmac.compare_digest(challenge['sig'],mac(key,('coordinator|'+nonce).encode())): raise RuntimeError('coordinator signature invalid')
    Path(ready_path).write_text(str(os.getpid()))
    while True:
        line=f.readline()
        if not line: break
        msg=json.loads(line)
        if msg.get('type')=='stop': break
        if msg.get('type')=='tasks':
            for index,dot in enumerate(msg['ids'],1):
                time.sleep(DELAY)
                f.write((json.dumps({'type':'done','id':dot,'pid':os.getpid(),'sent_ns':time.time_ns()})+'\n').encode())
                if index % 100 == 0:
                    f.write((json.dumps({'type':'heartbeat','pid':os.getpid(),'at_ns':time.time_ns()})+'\n').encode())
    s.close()
def harness():
    if DB.exists(): DB.unlink()
    db_init()
    server=socket.socket(); server.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); server.bind(('127.0.0.1',0)); server.listen(1); server.settimeout(10)
    port=server.getsockname()[1]; ready=ROOT/'peer.ready'
    peer=subprocess.Popen([sys.executable,__file__,'--peer',str(port),KEY.hex(),str(ready)],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    conn,_=server.accept(); conn.settimeout(0.25); f=conn.makefile('rwb',buffering=0)
    nonce=secrets.token_hex(24); f.write((json.dumps({'nonce':nonce})+'\n').encode())
    auth=json.loads(f.readline())
    if auth.get('role')!='peer' or not hmac.compare_digest(auth.get('sig',''),mac(KEY,('peer|'+nonce).encode())): raise RuntimeError('peer authentication failed')
    f.write((json.dumps({'sig':mac(KEY,('coordinator|'+nonce).encode())})+'\n').encode())
    peer_pid=peer.pid; ids_peer=list(range(5000,10000)); ids_local=list(range(0,5000))
    started=time.perf_counter_ns(); heartbeat_count=0; peer_heartbeat_count=0; messages=0; latencies=[]; remote_done=set(); killed=False
    f.write((json.dumps({'type':'tasks','ids':ids_peer})+'\n').encode()); messages+=1
    last_hb=time.monotonic()
    def local_work():
        for dot in ids_local:
            time.sleep(DELAY); commit_dot(dot,'coordinator')
    local=threading.Thread(target=local_work); local.start(); kill_after=450
    while len(remote_done)<len(ids_peer):
        now=time.monotonic()
        if now-last_hb>=0.05:
            try: f.write((json.dumps({'type':'heartbeat','lease_ms':500,'at_ns':time.time_ns()})+'\n').encode()); messages+=1; heartbeat_count+=1
            except (BrokenPipeError,OSError): pass
            last_hb=now
        try:
            line=f.readline()
            if not line: break
            msg=json.loads(line)
            if msg.get('type')=='heartbeat': peer_heartbeat_count+=1; messages+=1
            elif msg.get('type')=='done':
                dot=msg['id']; remote_done.add(dot); messages+=1
                latencies.append(max(0,time.time_ns()-msg['sent_ns'])); commit_dot(dot,'peer')
                if not killed and len(remote_done)>=kill_after:
                    peer.kill(); killed=True; break
        except socket.timeout: continue
        except (OSError,ValueError): break
    if not killed: peer.kill(); killed=True
    peer.wait(timeout=5); time.sleep(0.55)
    reclaimed=0
    for dot in ids_peer:
        if commit_dot(dot,'coordinator-failover'): reclaimed+=1
    local.join()
    c=sqlite3.connect(DB); count=c.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]
    distinct=c.execute('SELECT COUNT(DISTINCT dot_id) FROM receipts').fetchone()[0]
    rows=c.execute('SELECT dot_id,owner,committed_ns FROM receipts ORDER BY dot_id').fetchall(); c.close()
    ids=[r[0] for r in rows]; complete=(ids==list(range(N)))
    ledger=ROOT/'receipts.jsonl'
    ledger.write_text(''.join(json.dumps({'dot_id':r[0],'owner':r[1],'committed_ns':r[2]},sort_keys=True)+'\n' for r in rows))
    ledger_sha256=hashlib.sha256(ledger.read_bytes()).hexdigest()
    elapsed=(time.perf_counter_ns()-started)/1e9
    proof={'schema':'heavenzfire.peer-failover-proof.v1','scope':'sandbox-direct-two-os-process-loopback-only','result':'PASS' if count==N and distinct==N and complete and killed else 'HOLD',
      'dots_requested':N,'dots_committed':count,'unique_receipts':distinct,'complete_id_coverage':complete,'duplicate_receipts':count-distinct,
      'peer_pid':peer_pid,'coordinator_pid':os.getpid(),'peer_killed_mid_run':killed,'peer_completed_before_kill':len(remote_done),
      'peer_shard_size':len(ids_peer),'coordinator_shard_size':len(ids_local),'reclaimed_by_survivor':reclaimed,
      'loopback_port':port,'tcp_messages':messages,'coordinator_heartbeats_sent':heartbeat_count,'peer_heartbeats_received':peer_heartbeat_count,'lease_expiry_wait_seconds':0.55,'receipt_ledger_sha256':ledger_sha256,'handshake':'HMAC-SHA256 challenge/response verified',
      'lease_ms':500,'failover':'uncommitted peer shard reclaimed by survivor using SQLite INSERT OR IGNORE + primary key',
      'elapsed_seconds':round(elapsed,6),'throughput_dots_per_second':round(count/elapsed,2),
      'peer_ack_latency_ns_p50':sorted(latencies)[len(latencies)//2] if latencies else None,
      'peer_ack_latency_ns_p95':sorted(latencies)[int(len(latencies)*.95)] if latencies else None,
      'recovery_semantics':'exactly-once durable receipt commit; at-least-once execution may occur for uncommitted work',
      'inference':0,'model_pulls':0,'external_network_calls':0,'secrets_persisted':0,'spend_usd':0}
    signing_key=Ed25519PrivateKey.generate()
    public_key=signing_key.public_key().public_bytes(encoding=serialization.Encoding.Raw,format=serialization.PublicFormat.Raw)
    raw=json.dumps(proof,sort_keys=True,separators=(',',':')).encode()
    proof['proof_sha256']=hashlib.sha256(raw).hexdigest(); proof['signature_algorithm']='Ed25519'
    proof['verification_key_hex']=public_key.hex(); proof['signature']=base64.b64encode(signing_key.sign(raw)).decode()
    PROOF.write_text(json.dumps(proof,indent=2,sort_keys=True)+'\n')
    conn.close(); server.close(); print(json.dumps(proof,indent=2,sort_keys=True))
    if proof['result']!='PASS': raise SystemExit(2)
if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--peer',nargs=3); a=p.parse_args()
    if a.peer: peer_main(int(a.peer[0]),a.peer[1],a.peer[2])
    else: harness()
