"""Synthetic-only Dots hardening. No live intake, contact, or payment path.

HMAC-SHA256 is the stdlib-only signing design. Each approver needs a unique,
high-entropy key held outside Git (OS secret store/HSM). HMAC authenticates
within this trust boundary; it is not public-key non-repudiation.
"""
from __future__ import annotations
import argparse, hashlib, hmac, json, os, re, sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

GENESIS = "0" * 64
EVENT_FIELDS = {"decision_id","policy_version","status","reason_codes","payload_sha256",
                "evidence_manifest_sha256","actor_pseudonymous_ref","timestamp_utc"}
REQUEST_FIELDS = {"evidence_manifest","evidence_manifest_sha256","fap","approval_binding","approvals"}
MANIFEST_FIELDS = {"content_bytes","sha256","evidence_ref"}
FAP_FIELDS = {"provider_type","screening_type","screening_completed","status","evidence_ref","reviewer_id","written_reason"}
BINDING_FIELDS = {"payee_id","amount_minor","currency","purpose","funding_restriction","evidence_digest"}
APPROVAL_FIELDS = BINDING_FIELDS | {"subject_id","role","signature","expires_at","nonce"}
SWITCHES = ("intake_enabled","eligibility_service_enabled","payment_intent_enabled","payment_execution_enabled",
            "fundraising_enabled","external_contact_enabled","public_communications_enabled",
            "child_data_collection_enabled","phi_collection_enabled","automated_adverse_decisions_enabled")
CONFIG_SCHEMA = "heavenzfire.dots.fail-closed-config.v1"
MAX_REQUEST_BYTES = 262144
PHI_PATTERNS = (
 ("SSN_PATTERN_DETECTED", re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")),
 ("SSN_COMPACT_PATTERN_DETECTED", re.compile(r"(?<!\d)\d{9}(?!\d)")),
 ("MEDICAL_RECORD_IDENTIFIER_PATTERN_DETECTED", re.compile(r"\b(?:MRN|medical record number)\s*[:#-]?\s*[A-Z0-9-]{5,}\b",re.I)),
 ("DATE_OF_BIRTH_PATTERN_DETECTED", re.compile(r"(?<!\d)(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}(?!\d)")),
 ("FINANCIAL_ACCOUNT_PATTERN_DETECTED", re.compile(r"\b(?:account|routing)\s*(?:number|#)?\s*[:#-]?\s*\d{6,}\b",re.I)),
 ("EMAIL_PATTERN_DETECTED", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",re.I)),
 ("PHONE_PATTERN_DETECTED", re.compile(r"(?<!\d)(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?!\d)")),
)
FORBIDDEN_KEYS = {"child_name","patient_name","date_of_birth","dob","ssn","social_security_number",
 "medical_record_number","mrn","diagnosis","medical_record","clinical_notes","insurance_member_id",
 "bank_account","routing_number","payment_card","patient_id","member_id"}

def _json_default(v):
    if isinstance(v, bytes): return {"bytes_sha256": hashlib.sha256(v).hexdigest(), "length": len(v)}
    raise TypeError("unsupported canonical value")

def canonical(v: Any) -> bytes:
    return json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False,default=_json_default).encode()

def sha256(data: bytes) -> str: return hashlib.sha256(data).hexdigest()

def contains_phi(v: Any, field: str | None = None) -> bool:
    if isinstance(v,dict):
        for k,x in v.items():
            key=str(k).lower()
            if key in FORBIDDEN_KEYS or contains_phi(x,key): return True
        return False
    if isinstance(v,(list,tuple)): return any(contains_phi(x,field) for x in v)
    if isinstance(v,bytes):
        try: v=v.decode("utf-8",errors="strict")
        except UnicodeDecodeError: return True
    if isinstance(v,str):
        for code,pattern in PHI_PATTERNS:
            if field in {"timestamp_utc","expires_at","issued_at"} and code=="DATE_OF_BIRTH_PATTERN_DETECTED":
                continue
            if pattern.search(v): return True
    return False

def _fsync(path: Path):
    fd=os.open(str(path),os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)

class DurableHashChainLedger:
    """SQLite WAL/FULL append-only store. Filesystem durability remains deployment-dependent."""
    def __init__(self,database,initialize=True):
        if str(database)==":memory:": raise ValueError("file-backed ledger required")
        self.path=Path(database)
        if not initialize and not self.path.is_file():
            raise FileNotFoundError("ledger file does not exist")
        if initialize:
            self.path.parent.mkdir(parents=True,exist_ok=True)
            with self._db() as db:
                db.execute("PRAGMA journal_mode=WAL"); db.execute("PRAGMA synchronous=FULL")
                db.execute("""CREATE TABLE IF NOT EXISTS ledger_events(
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,event_json TEXT NOT NULL,
                    previous_hash TEXT NOT NULL,event_hash TEXT NOT NULL UNIQUE)""")
                db.executescript("""CREATE TRIGGER IF NOT EXISTS no_ledger_update BEFORE UPDATE ON ledger_events
                    BEGIN SELECT RAISE(ABORT,'append-only ledger'); END;
                    CREATE TRIGGER IF NOT EXISTS no_ledger_delete BEFORE DELETE ON ledger_events
                    BEGIN SELECT RAISE(ABORT,'append-only ledger'); END;""")
            self._sync_files()
    def _db(self):
        db=sqlite3.connect(str(self.path),timeout=10,isolation_level=None)
        db.execute("PRAGMA busy_timeout=10000"); db.execute("PRAGMA synchronous=FULL")
        return db
    def _sync_files(self):
        for p in (self.path,Path(str(self.path)+"-wal")):
            if p.exists(): _fsync(p)
        _fsync(self.path.parent)
    def append(self,event: Mapping[str,Any]):
        if not isinstance(event,Mapping) or set(event)-EVENT_FIELDS: raise ValueError("event schema invalid")
        safe=dict(event)
        if contains_phi(safe): raise ValueError("PHI prohibited in ledger")
        db=self._db()
        try:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT event_hash FROM ledger_events ORDER BY seq DESC LIMIT 1").fetchone()
            prev=row[0] if row else GENESIS
            eh=sha256(canonical({"previous_hash":prev,"event":safe}))
            db.execute("INSERT INTO ledger_events(event_json,previous_hash,event_hash) VALUES(?,?,?)",
                       (canonical(safe).decode(),prev,eh))
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction: db.execute("ROLLBACK")
            raise
        finally: db.close()
        self._sync_files()
        return {**safe,"previous_hash":prev,"event_hash":eh}
    def verify(self):
        prev=GENESIS; count=0
        try:
            with self._db() as db:
                rows=db.execute("SELECT seq,event_json,previous_hash,event_hash FROM ledger_events ORDER BY seq").fetchall()
            for seq,raw,stored_prev,stored_hash in rows:
                event=json.loads(raw)
                if not isinstance(event,dict) or set(event)-EVENT_FIELDS or contains_phi(event):
                    return {"valid":False,"events":count,"failed_seq":seq,"reason":"EVENT_SCHEMA_OR_PHI"}
                expected=sha256(canonical({"previous_hash":prev,"event":event}))
                if stored_prev!=prev or not hmac.compare_digest(stored_hash,expected):
                    return {"valid":False,"events":count,"failed_seq":seq,"reason":"HASH_CHAIN_MISMATCH"}
                prev=stored_hash; count+=1
            return {"valid":True,"events":count,"head":prev}
        except Exception:
            return {"valid":False,"events":count,"reason":"LEDGER_READ_OR_PARSE_FAILURE"}

def validate_request_schema(req):
    if not isinstance(req,dict): return False,"REQUEST_OBJECT_INVALID"
    try: size=len(canonical(req))
    except Exception: return False,"REQUEST_ENCODING_INVALID"
    if size>MAX_REQUEST_BYTES: return False,"REQUEST_TOO_LARGE"
    if set(req)-REQUEST_FIELDS: return False,"UNKNOWN_REQUEST_FIELD"
    manifest=req.get("evidence_manifest")
    if manifest is not None:
        if not isinstance(manifest,list) or len(manifest)>32: return False,"MANIFEST_SCHEMA_OR_SIZE_INVALID"
        for x in manifest:
            if not isinstance(x,dict) or set(x)-MANIFEST_FIELDS: return False,"UNKNOWN_MANIFEST_FIELD"
    fap=req.get("fap")
    if fap is not None and (not isinstance(fap,dict) or set(fap)-FAP_FIELDS): return False,"UNKNOWN_FAP_FIELD"
    binding=req.get("approval_binding")
    if binding is not None and (not isinstance(binding,dict) or set(binding)-BINDING_FIELDS): return False,"UNKNOWN_APPROVAL_BINDING_FIELD"
    approvals=req.get("approvals")
    if approvals is not None:
        if not isinstance(approvals,list) or len(approvals)>2: return False,"APPROVAL_LIST_INVALID"
        for x in approvals:
            if not isinstance(x,dict) or set(x)-APPROVAL_FIELDS: return False,"UNKNOWN_APPROVAL_FIELD"
    return True,"SCHEMA_VALID"

def _signed_bytes(a):
    return canonical({k:a[k] for k in sorted(APPROVAL_FIELDS-{"signature"}) if k in a})

def sign_approval(approval,key: bytes):
    """Issuer helper; production key retrieval/custody is deliberately external."""
    return hmac.new(key,_signed_bytes(approval),hashlib.sha256).hexdigest()

def authenticate_signed_approvals(approvals,*,keys_by_subject: Mapping[str,bytes],now,
                                   nonce_store,expected_binding: Mapping[str,Any] | None = None,
                                   revoked_subjects=None,revoked_nonces=None):
    from dots_request_controls import ALLOW,ABSTAIN,DENY
    from sqlite_nonce_store import NonceClaim,NonceAlreadyConsumed
    revoked_subjects=revoked_subjects or set(); revoked_nonces=revoked_nonces or set()
    if not isinstance(expected_binding,Mapping) or set(expected_binding)!=BINDING_FIELDS:
        return ABSTAIN,["EXPECTED_APPROVAL_SCOPE_MISSING_OR_INVALID"]
    if not isinstance(approvals,list) or len(approvals)!=2: return ABSTAIN,["TWO_SIGNED_APPROVALS_REQUIRED"]
    subjects=[]; roles=[]; claims=[]; scopes=[]; now=now.astimezone(timezone.utc)
    for a in approvals:
        if not isinstance(a,dict) or set(a)-APPROVAL_FIELDS: return DENY,["APPROVAL_ENVELOPE_INVALID"]
        sub,role,nonce=a.get("subject_id"),a.get("role"),a.get("nonce")
        if not isinstance(sub,str) or not sub or sub in revoked_subjects: return DENY,["APPROVER_MISSING_OR_REVOKED"]
        if sub in subjects: return DENY,["DUAL_APPROVAL_IDENTITY_COLLISION"]
        key=keys_by_subject.get(sub)
        if not isinstance(key,bytes) or len(key)<32: return ABSTAIN,["APPROVER_KEY_UNAVAILABLE_OR_WEAK"]
        try:
            exp=datetime.fromisoformat(a["expires_at"].replace("Z","+00:00"))
            if exp.tzinfo is None or exp<=now: return ABSTAIN,["APPROVAL_EXPIRED_OR_TIMEZONE_INVALID"]
        except (KeyError,TypeError,ValueError): return ABSTAIN,["APPROVAL_EXPIRY_INVALID"]
        if not isinstance(nonce,str) or not nonce or nonce in revoked_nonces: return DENY,["APPROVAL_NONCE_MISSING_OR_REVOKED"]
        sig=a.get("signature")
        if not isinstance(sig,str) or not hmac.compare_digest(sig,sign_approval(a,key)):
            return ABSTAIN,["APPROVAL_SIGNATURE_INVALID"]
        subjects.append(sub); roles.append(role)
        scope={k:a.get(k) for k in BINDING_FIELDS}
        if scope!=dict(expected_binding): return DENY,["APPROVAL_SCOPE_MISMATCH"]
        scopes.append(scope)
        claims.append(NonceClaim(nonce,sha256(_signed_bytes(a)),exp))
    if len(set(subjects))!=2: return DENY,["DUAL_APPROVAL_IDENTITY_COLLISION"]
    if scopes[0]!=scopes[1]: return DENY,["APPROVAL_SCOPE_MISMATCH"]
    if set(roles)!={"sponsor_finance_approver","sponsor_program_approver"}: return DENY,["APPROVER_ROLE_PAIR_INVALID"]
    try: nonce_store.consume_many(claims,now=now)
    except NonceAlreadyConsumed: return DENY,["APPROVAL_REPLAY_REJECTED"]
    except Exception: return ABSTAIN,["NONCE_STORE_UNAVAILABLE"]
    return ALLOW,[]

def validate_fail_closed_config(config,verify_change_record=None):
    from dots_request_controls import ABSTAIN,DENY
    if not isinstance(config,dict): return DENY,["CONFIG_OBJECT_INVALID"]
    if config.get("schema")!=CONFIG_SCHEMA: return ABSTAIN,["CONFIG_SCHEMA_MISSING_OR_UNKNOWN"]
    if set(config)-{"schema","switches","execution_authorized","change_record"}: return ABSTAIN,["UNKNOWN_CONFIG_FIELD"]
    sw=config.get("switches")
    if not isinstance(sw,dict) or set(sw)!=set(SWITCHES): return ABSTAIN,["SWITCH_SET_MISSING_OR_UNKNOWN"]
    if config.get("execution_authorized") is not False: return DENY,["EXECUTION_AUTHORIZATION_MUST_REMAIN_FALSE"]
    if any(v is not False for v in sw.values()):
        record=config.get("change_record")
        if not isinstance(record,dict) or verify_change_record is None: return DENY,["SWITCH_ON_WITHOUT_SIGNED_CHANGE_RECORD"]
        try: valid=verify_change_record(record) is True
        except Exception: valid=False
        if not valid: return DENY,["SIGNED_CHANGE_RECORD_INVALID"]
        return DENY,["ACTIVATION_PROHIBITED_IN_SYNTHETIC_ONLY_BUILD"]
    if config.get("change_record") is not None: return ABSTAIN,["UNEXPECTED_CHANGE_RECORD"]
    return ABSTAIN,["ALL_SWITCHES_EXPLICITLY_OFF_SYNTHETIC_ONLY"]

def main(argv=None):
    parser=argparse.ArgumentParser(); sub=parser.add_subparsers(dest="cmd",required=True)
    v=sub.add_parser("verify"); v.add_argument("--ledger",required=True)
    a=parser.parse_args(argv)
    try:
        result=DurableHashChainLedger(a.ledger,initialize=False).verify()
    except Exception:
        result={"valid":False,"events":0,"reason":"LEDGER_FILE_MISSING_OR_UNREADABLE"}
    print(json.dumps(result,sort_keys=True))
    return 0 if result.get("valid") is True else 2
if __name__=="__main__": raise SystemExit(main())
