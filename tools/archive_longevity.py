"""Self-describing, dual-hash archive format and deterministic replay primitives."""
import base64, hashlib, hmac, json, re
from collections.abc import Mapping

FORMAT_ID="heavenzfire.archive"
FORMAT_VERSION="1"
SCHEMA_VERSION="1.1.0"
SERIALIZATION="canonical-json-utf8-v1"
PAYLOAD_ENCODING="base64-rfc4648"
HASH_ALGORITHMS=("sha256","sha512")
RNG_ALGORITHM="hmac-sha256-counter-v1"
_ID=re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
_MIGRATIONS={}

def canonical_json(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode("utf-8")

def _pairs(pairs):
    out={}
    for k,v in pairs:
        if k in out: raise ValueError("duplicate JSON key: "+k)
        out[k]=v
    return out

def _decode(data):
    if not isinstance(data,bytes): raise TypeError("archive must be bytes")
    try: obj=json.loads(data.decode("utf-8"),object_pairs_hook=_pairs)
    except (UnicodeDecodeError,json.JSONDecodeError) as e: raise ValueError("invalid UTF-8 JSON") from e
    if not isinstance(obj,dict): raise ValueError("archive root must be object")
    if canonical_json(obj)!=data: raise ValueError("archive is not canonical JSON")
    return obj

def _digests(payload):
    return {a:hashlib.new(a,payload).hexdigest() for a in HASH_ALGORITHMS}

class DeterministicRNG:
    """Replay-only HMAC counter stream. Never use for keys, nonces, salts or tokens."""
    algorithm=RNG_ALGORITHM
    def __init__(self,seed):
        if isinstance(seed,str): seed=seed.encode()
        if not isinstance(seed,bytes) or not seed: raise ValueError("seed must be non-empty bytes or text")
        self.key=hashlib.sha256(b"HF-REPLAY-SEED-v1\0"+seed).digest()
        self.counter=0; self.buffer=bytearray()
    def randbytes(self,n):
        if not isinstance(n,int) or isinstance(n,bool) or n<0: raise ValueError("length must be non-negative integer")
        while len(self.buffer)<n:
            self.buffer.extend(hmac.new(self.key,b"HF-REPLAY-BLOCK-v1\0"+self.counter.to_bytes(16,"big"),hashlib.sha256).digest())
            self.counter+=1
        out=bytes(self.buffer[:n]); del self.buffer[:n]; return out

def build_archive(records,*,created_at,media_types=None):
    if not isinstance(created_at,str) or not created_at: raise ValueError("explicit created_at required")
    if not isinstance(records,Mapping): raise TypeError("records must be a mapping")
    media_types=media_types or {}; rows=[]
    for rid in sorted(records):
        payload=records[rid]
        if not isinstance(rid,str) or not _ID.fullmatch(rid): raise ValueError("invalid record_id: "+repr(rid))
        if not isinstance(payload,bytes): raise TypeError("record payload must be bytes")
        mt=media_types.get(rid,"application/octet-stream")
        if not isinstance(mt,str) or not mt: raise ValueError("invalid media_type")
        rows.append({"record_id":rid,"media_type":mt,"payload_b64":base64.b64encode(payload).decode("ascii"),"digests":_digests(payload)})
    return canonical_json({"format_id":FORMAT_ID,"format_version":FORMAT_VERSION,"schema_version":SCHEMA_VERSION,
      "serialization":SERIALIZATION,"payload_encoding":PAYLOAD_ENCODING,"hash_algorithms":list(HASH_ALGORITHMS),
      "deterministic_rng":{"algorithm":RNG_ALGORITHM,"purpose":"replay-only; never cryptographic material"},
      "created_at":created_at,"records":rows})

def verify_archive(data):
    a=_decode(data)
    required={"format_id","format_version","schema_version","serialization","payload_encoding","hash_algorithms","deterministic_rng","created_at","records"}
    if set(a)!=required: raise ValueError("archive fields do not match schema")
    if a["format_id"]!=FORMAT_ID or a["format_version"]!=FORMAT_VERSION: raise ValueError("unsupported archive format")
    if a["schema_version"]!=SCHEMA_VERSION: raise ValueError("unsupported schema version: "+repr(a["schema_version"]))
    if a["serialization"]!=SERIALIZATION or a["payload_encoding"]!=PAYLOAD_ENCODING: raise ValueError("unsupported encoding")
    if a["hash_algorithms"]!=list(HASH_ALGORITHMS): raise ValueError("hash algorithm declaration mismatch or unsupported algorithm")
    if a["deterministic_rng"]!={"algorithm":RNG_ALGORITHM,"purpose":"replay-only; never cryptographic material"}: raise ValueError("unknown RNG contract")
    if not isinstance(a["created_at"],str) or not a["created_at"] or not isinstance(a["records"],list): raise ValueError("invalid archive metadata")
    seen=set(); total=0
    for r in a["records"]:
        if not isinstance(r,dict) or set(r)!={"record_id","media_type","payload_b64","digests"}: raise ValueError("invalid record envelope")
        rid=r["record_id"]
        if not isinstance(rid,str) or not _ID.fullmatch(rid) or rid in seen: raise ValueError("invalid or duplicate record_id")
        seen.add(rid)
        if not isinstance(r["media_type"],str) or not r["media_type"]: raise ValueError("invalid media_type")
        try: payload=base64.b64decode(r["payload_b64"],validate=True)
        except (ValueError,TypeError) as e: raise ValueError("invalid base64 payload") from e
        if not isinstance(r["digests"],dict) or set(r["digests"])!=set(HASH_ALGORITHMS): raise ValueError("invalid digest declarations")
        actual=_digests(payload)
        for alg in HASH_ALGORITHMS:
            if not isinstance(r["digests"][alg],str) or not hmac.compare_digest(actual[alg],r["digests"][alg]): raise ValueError(alg+" mismatch for "+rid)
        total+=len(payload)
    if [r["record_id"] for r in a["records"]]!=sorted(seen): raise ValueError("records are not sorted")
    return {"valid":True,"schema_version":a["schema_version"],"records_checked":len(seen),"payload_bytes":total,"hashes_checked":len(seen)*2,"hash_algorithms":list(HASH_ALGORITHMS)}

def register_migration(source,target,transform):
    if not source or not target or source==target or not callable(transform): raise ValueError("invalid migration registration")
    if (source,target) in _MIGRATIONS: raise ValueError("migration already registered")
    _MIGRATIONS[(source,target)]=transform

def migrate_document(document,target=SCHEMA_VERSION):
    if not isinstance(document,dict): raise TypeError("migration document must be an object")
    if not isinstance(target,str) or not target: raise ValueError("target schema version required")
    current=dict(document); source=current.get("schema_version"); seen={source}
    if not isinstance(source,str) or not source: raise ValueError("source schema version required")
    while source!=target:
        edges=[(dst,fn) for (src,dst),fn in _MIGRATIONS.items() if src==source]
        if len(edges)!=1: raise ValueError("no unique migration path from "+source+" to "+target)
        dst,fn=edges[0]
        if dst in seen: raise ValueError("migration cycle detected")
        nxt=fn(current)
        if not isinstance(nxt,dict) or nxt.get("schema_version")!=dst: raise ValueError("migration target mismatch")
        current=nxt; source=dst; seen.add(dst)
    # A no-op migration to the current production schema must not bypass validation.
    if target==SCHEMA_VERSION:
        verify_archive(canonical_json(current))
    return current

def _migrate_1_0(old):
    required={"format_id","format_version","schema_version","serialization","payload_encoding","created_at","records"}
    if set(old)!=required: raise ValueError("v1.0 archive fields do not match schema")
    if old.get("schema_version")!="1.0.0": raise ValueError("unsupported v1.0 schema")
    if old.get("format_id")!=FORMAT_ID or old.get("format_version")!=FORMAT_VERSION: raise ValueError("unsupported v1.0 format")
    if old.get("serialization")!=SERIALIZATION or old.get("payload_encoding")!=PAYLOAD_ENCODING: raise ValueError("unsupported v1.0 encoding")
    rows=old.get("records")
    if not isinstance(rows,list): raise ValueError("v1.0 records must be a list")
    payloads={}; types={}
    for r in rows:
        if not isinstance(r,dict) or set(r)!={"record_id","media_type","payload_b64","sha256"}: raise ValueError("invalid v1.0 record")\n        if r["record_id"] in payloads: raise ValueError("duplicate v1.0 record_id")
        try: p=base64.b64decode(r["payload_b64"],validate=True)
        except (ValueError,TypeError) as e: raise ValueError("invalid v1.0 base64") from e
        if not hmac.compare_digest(hashlib.sha256(p).hexdigest(),r["sha256"]): raise ValueError("v1.0 sha256 mismatch")
        payloads[r["record_id"]]=p; types[r["record_id"]]=r["media_type"]
    return _decode(build_archive(payloads,created_at=old["created_at"],media_types=types))

register_migration("1.0.0",SCHEMA_VERSION,_migrate_1_0)
