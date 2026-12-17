"""Transactional replay store with an independently held checkpoint interface."""
from __future__ import annotations
import hashlib, json, sqlite3
from pathlib import Path
from typing import Protocol
class ReplayError(RuntimeError): pass
class Checkpoint(Protocol):
    def read_head(self) -> str: ...
    def compare_and_advance(self, expected: str, new_head: str) -> bool: ...
class MemoryCheckpoint:
    """Test fixture only; not a production rollback anchor."""
    def __init__(self, head: str = "0" * 64): self.head = head
    def read_head(self) -> str: return self.head
    def compare_and_advance(self, expected: str, new_head: str) -> bool:
        if self.head != expected: return False
        self.head = new_head
        return True
def canonical(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")
class SQLiteReplayStore:
    """SQLite nonce/sequence ledger for local processes sharing one database."""
    def __init__(self, path: str | Path, checkpoint: Checkpoint):
        self.path, self.checkpoint = str(path), checkpoint
        with self._connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("PRAGMA synchronous=FULL")
            db.execute("""CREATE TABLE IF NOT EXISTS events (
                sequence INTEGER PRIMARY KEY, nonce TEXT NOT NULL UNIQUE,
                evidence_sha256 TEXT NOT NULL, previous_hash TEXT NOT NULL,
                record_hash TEXT NOT NULL UNIQUE)""")
            db.execute("""CREATE TABLE IF NOT EXISTS outbox (
                command_id TEXT PRIMARY KEY, evidence_sha256 TEXT NOT NULL,
                decision_hash TEXT NOT NULL,
                state TEXT NOT NULL CHECK(state IN ('pending','claimed','done','failed')))""")
        self.verify_checkpoint()
    def _connect(self):
        db=sqlite3.connect(self.path,timeout=10,isolation_level=None)
        db.execute("PRAGMA foreign_keys=ON")
        return db
    def _verify_chain(self,db):
        previous,expected_sequence="0"*64,1
        for sequence,nonce,evidence_sha256,previous_hash,record_hash in db.execute(
            "SELECT sequence,nonce,evidence_sha256,previous_hash,record_hash FROM events ORDER BY sequence"):
            if sequence!=expected_sequence or previous_hash!=previous: raise ReplayError("replay_chain_structure_mismatch")
            body={"sequence":sequence,"nonce":nonce,"evidence_sha256":evidence_sha256,"previous_hash":previous}
            calculated=hashlib.sha256(canonical(body)).hexdigest()
            if calculated!=record_hash: raise ReplayError("replay_chain_hash_mismatch")
            previous,expected_sequence=calculated,expected_sequence+1
        return expected_sequence-1,previous
    def verify_checkpoint(self):
        with self._connect() as db: _,head=self._verify_chain(db)
        if self.checkpoint.read_head()!=head: raise ReplayError("independent_checkpoint_mismatch")
        return head
    def consume(self,nonce:str,sequence:int,evidence_sha256:str)->str:
        if not isinstance(nonce,str) or not nonce or type(sequence)is not int or sequence<1:
            raise ReplayError("malformed_replay_identity")
        if not isinstance(evidence_sha256,str) or len(evidence_sha256)!=64:
            raise ReplayError("malformed_evidence_digest")
        db=self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            current,previous=self._verify_chain(db)
            if self.checkpoint.read_head()!=previous: raise ReplayError("independent_checkpoint_mismatch")
            if db.execute("SELECT 1 FROM events WHERE nonce=?",(nonce,)).fetchone():
                raise ReplayError("nonce_replay")
            if sequence<=current: raise ReplayError("replayed_sequence")
            if sequence!=current+1: raise ReplayError("sequence_gap")
            body={"sequence":sequence,"nonce":nonce,"evidence_sha256":evidence_sha256,"previous_hash":previous}
            digest=hashlib.sha256(canonical(body)).hexdigest()
            db.execute("INSERT INTO events VALUES(?,?,?,?,?)",(sequence,nonce,evidence_sha256,previous,digest))
            # Anchor advances before DB commit. Crash in between creates mismatch and fail-closed recovery.
            if not self.checkpoint.compare_and_advance(previous,digest):
                raise ReplayError("checkpoint_compare_and_advance_failed")
            db.execute("COMMIT")
            return digest
        except Exception:
            try: db.execute("ROLLBACK")
            except sqlite3.Error: pass
            raise
        finally: db.close()
    def enqueue(self,command_id:str,evidence_sha256:str,decision_hash:str):
        if not all(isinstance(x,str) and x for x in (command_id,evidence_sha256,decision_hash)):
            raise ReplayError("malformed_outbox_record")
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("INSERT INTO outbox VALUES(?,?,?,'pending')",(command_id,evidence_sha256,decision_hash))
            db.execute("COMMIT")
    def claim(self,command_id:str,evidence_sha256:str,decision_hash:str)->bool:
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT evidence_sha256,decision_hash,state FROM outbox WHERE command_id=?",(command_id,)).fetchone()
            if row!=(evidence_sha256,decision_hash,"pending"):
                db.execute("ROLLBACK"); return False
            db.execute("UPDATE outbox SET state='claimed' WHERE command_id=? AND state='pending'",(command_id,))
            changed=db.execute("SELECT changes()").fetchone()[0]==1
            db.execute("COMMIT")
            return bool(changed)
