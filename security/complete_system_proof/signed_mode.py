"""Signed ternary envelopes and durable replay for the gyroid cell fabric.
HMAC-SHA256 is a controlled fixture authenticator, not a production trust root.
"""
from __future__ import annotations
from dataclasses import dataclass, asdict, is_dataclass
from enum import IntEnum
from pathlib import Path
from typing import Any, Callable
import hashlib, hmac, json, math, os, sqlite3, tempfile
class Decision(IntEnum):
 DENY=-1
 ABSTAIN=0
 ALLOW=1
def canonical(value:Any)->bytes:
 if is_dataclass(value):value=asdict(value)
 return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def digest(value:Any)->str:return hashlib.sha256(canonical(value)).hexdigest()
def compose(values)->Decision:
 vals=list(values)
 if not vals:return Decision.ABSTAIN
 if any(type(v) not in (int,Decision) or int(v) not in (-1,0,1) for v in vals):return Decision.ABSTAIN
 if any(int(v)==-1 for v in vals):return Decision.DENY
 if any(int(v)==0 for v in vals):return Decision.ABSTAIN
 return Decision.ALLOW
@dataclass(frozen=True)
class SignedDecision:
 decision:int
 reason:str
 evidence_sha256:str
 provenance:str
 nonce:str
 sequence:int
 issued_at:float
 expires_at:float
 decided_at:float
 policy_version:str
 cell_id:str
 scale:int
 algorithm:str
 signature:str
def _body(record):return {k:v for k,v in asdict(record).items() if k!="signature"}
def sign_decision(decision:int,reason:str,evidence:Any,key:bytes,*,policy_version:str,cell_id:str,scale:int,decided_at:float)->SignedDecision:
 if not isinstance(key,bytes) or len(key)<32:raise ValueError("fixture_key_must_be_32_bytes")
 if type(decision) is not int or decision not in (-1,0,1):raise ValueError("invalid_ternary_value")
 payload=getattr(evidence,"payload",None);payload_hash=getattr(evidence,"payload_sha256",None)
 if not isinstance(payload_hash,str) or digest(payload)!=payload_hash:raise ValueError("evidence_digest_mismatch")
 provenance=getattr(evidence,"attestation_ref",None);nonce=getattr(evidence,"nonce",None);sequence=getattr(evidence,"sequence",None)
 issued=getattr(evidence,"issued_at",None);expires=getattr(evidence,"expires_at",None)
 if not all(isinstance(x,str) and x for x in (provenance,nonce,policy_version,cell_id,reason)):raise ValueError("missing_signed_binding")
 if type(sequence) is not int or sequence<1 or type(scale) is not int or scale<0:raise ValueError("invalid_sequence_or_scale")
 if not all(type(x) in (int,float) and math.isfinite(x) for x in (issued,expires,decided_at)):raise ValueError("invalid_signed_timestamp")
 provisional=SignedDecision(decision,reason,payload_hash,provenance,nonce,sequence,float(issued),float(expires),float(decided_at),policy_version,cell_id,scale,"HMAC-SHA256-fixture","")
 tag=hmac.new(key,canonical(_body(provisional)),hashlib.sha256).hexdigest()
 return SignedDecision(**{**asdict(provisional),"signature":tag})
def verify_signed_decision(record:SignedDecision,evidence:Any,key:bytes,*,now:float,expected_cell:str,expected_scale:int,rederive:Callable[[Any,float],int])->bool:
 try:
  if not isinstance(record,SignedDecision) or not isinstance(key,bytes) or len(key)<32:return False
  if record.algorithm!="HMAC-SHA256-fixture" or record.cell_id!=expected_cell or record.scale!=expected_scale:return False
  if not math.isfinite(now) or record.issued_at>now or record.expires_at<=now or record.expires_at<record.issued_at or record.decided_at>now:return False
  if digest(getattr(evidence,"payload",None))!=record.evidence_sha256 or getattr(evidence,"payload_sha256",None)!=record.evidence_sha256:return False
  bindings=(("attestation_ref",record.provenance),("nonce",record.nonce),("sequence",record.sequence),("issued_at",record.issued_at),("expires_at",record.expires_at))
  if any(getattr(evidence,k,None)!=v for k,v in bindings):return False
  expected=hmac.new(key,canonical(_body(record)),hashlib.sha256).hexdigest()
  if not hmac.compare_digest(expected,record.signature):return False
  derived=rederive(evidence,now)
  return type(derived) in (int,Decision) and int(derived)==record.decision
 except Exception:return False
class FileCheckpoint:
 """Separate local checkpoint file; not a remote or hardware trust anchor."""
 def __init__(self,path:str|Path):self.path=Path(path)
 def read(self):
  if not self.path.exists():return (0,"0"*64)
  data=json.loads(self.path.read_text("utf-8"))
  if set(data)!={"sequence","head"} or type(data["sequence"]) is not int or not isinstance(data["head"],str) or len(data["head"])!=64:raise ValueError("checkpoint_malformed")
  return data["sequence"],data["head"]
 def write(self,sequence:int,head:str):
  self.path.parent.mkdir(parents=True,exist_ok=True);fd,tmp=tempfile.mkstemp(prefix=self.path.name+".",dir=self.path.parent)
  try:
   with os.fdopen(fd,"wb") as stream:stream.write(canonical({"sequence":sequence,"head":head}));stream.flush();os.fsync(stream.fileno())
   os.replace(tmp,self.path);dfd=os.open(self.path.parent,os.O_RDONLY)
   try:os.fsync(dfd)
   finally:os.close(dfd)
  finally:
   if os.path.exists(tmp):os.unlink(tmp)
def _replay_hash(sequence,previous,nonce,evidence_sha256,cell_id):
 return digest({"sequence":sequence,"previous":previous,"nonce":nonce,"evidence_sha256":evidence_sha256,"cell_id":cell_id})
class DurableReplayStore:
 """SQLite nonce chain plus separately stored checkpoint; detects DB-only rollback."""
 def __init__(self,db_path:str|Path,checkpoint_path:str|Path):
  self.db=Path(db_path);self.checkpoint=FileCheckpoint(checkpoint_path);self.db.parent.mkdir(parents=True,exist_ok=True)
  with sqlite3.connect(self.db) as con:
   con.execute("CREATE TABLE IF NOT EXISTS events(sequence INTEGER PRIMARY KEY,nonce TEXT UNIQUE NOT NULL,evidence_sha256 TEXT NOT NULL,cell_id TEXT NOT NULL,previous_hash TEXT NOT NULL,record_hash TEXT NOT NULL)");con.commit()
 def verify(self):return verify_replay_state(self.db,self.checkpoint.path)
 def consume(self,nonce:str,sequence:int,evidence_sha256:str,cell_id:str)->Decision:
  try:
   if not all(isinstance(x,str) and x for x in (nonce,evidence_sha256,cell_id)):return Decision.ABSTAIN
   if len(evidence_sha256)!=64 or any(c not in "0123456789abcdef" for c in evidence_sha256):return Decision.ABSTAIN
   if type(sequence) is not int or sequence<1:return Decision.ABSTAIN
   with sqlite3.connect(self.db,timeout=5,isolation_level=None) as con:
    con.execute("BEGIN IMMEDIATE")
    rows=con.execute("SELECT sequence,nonce,evidence_sha256,cell_id,previous_hash,record_hash FROM events ORDER BY sequence").fetchall()
    checked=verify_replay_state(self.db,self.checkpoint.path)
    if not checked["valid"]:con.execute("ROLLBACK");return Decision.DENY
    last=rows[-1][0] if rows else 0;head=rows[-1][5] if rows else "0"*64
    if any(row[1]==nonce for row in rows) or sequence<=last:con.execute("ROLLBACK");return Decision.DENY
    if sequence!=last+1:con.execute("ROLLBACK");return Decision.ABSTAIN
    new_head=_replay_hash(sequence,head,nonce,evidence_sha256,cell_id)
    con.execute("INSERT INTO events VALUES(?,?,?,?,?,?)",(sequence,nonce,evidence_sha256,cell_id,head,new_head));con.execute("COMMIT")
   try:self.checkpoint.write(sequence,new_head)
   except Exception:return Decision.ABSTAIN
   return Decision.ALLOW
  except Exception:return Decision.ABSTAIN
def verify_replay_state(db_path:str|Path,checkpoint_path:str|Path)->dict:
 """Independent recomputation of SQLite chain against a separately stored checkpoint."""
 try:
  cp=FileCheckpoint(checkpoint_path).read()
  with sqlite3.connect(db_path) as con:rows=con.execute("SELECT sequence,nonce,evidence_sha256,cell_id,previous_hash,record_hash FROM events ORDER BY sequence").fetchall()
  previous="0"*64
  for expected,row in enumerate(rows,1):
   seq,nonce,dig,cell,prior,record=row
   if seq!=expected or prior!=previous or not nonce or not cell or len(dig)!=64:return {"valid":False,"reason":"chain_structure_or_rollback","sequence":expected}
   calculated=_replay_hash(seq,prior,nonce,dig,cell)
   if not hmac.compare_digest(calculated,record):return {"valid":False,"reason":"chain_hash_mismatch","sequence":expected}
   previous=calculated
  if cp!=(len(rows),previous):return {"valid":False,"reason":"independent_checkpoint_mismatch","sequence":len(rows)}
  return {"valid":True,"sequence":len(rows),"head":previous}
 except Exception as exc:return {"valid":False,"reason":"replay_verifier_error:"+type(exc).__name__}

def compose_verified(records:list[tuple[SignedDecision,bool]])->Decision:
 """Compose only envelopes already independently verified by verify_signed_decision."""
 try:
  if not records:return Decision.ABSTAIN
  if any(type(verified) is not bool or verified is not True for _,verified in records):return Decision.ABSTAIN
  return compose(record.decision for record,_ in records)
 except Exception:return Decision.ABSTAIN
