"""Local-first deterministic knowledge ingestion and lexical retrieval."""
from __future__ import annotations
from dataclasses import dataclass
from hashlib import sha256
import math, re, sqlite3
from pathlib import Path
from typing import Any, Protocol, Sequence
from .ingest import DocumentRecord
from .ledger import EvidenceLedger
CHUNKER_VERSION="hf-char-window-v1"
_TOKEN=re.compile(r"[\w'-]+",re.UNICODE)
@dataclass(frozen=True)
class ChunkRecord:
    chunk_id:str; document_id:str; source_name:str; source_sha256:str
    chunk_index:int; start_char:int; end_char:int; chunker_version:str; text:str
    def to_dict(self)->dict[str,Any]: return {k:getattr(self,k) for k in self.__dataclass_fields__}
@dataclass(frozen=True)
class RetrievedChunk:
    chunk_id:str; source_name:str; source_sha256:str; start_char:int; end_char:int; text:str; score:float
    @property
    def citation(self)->dict[str,Any]:
        return {"source_name":self.source_name,"source_sha256":self.source_sha256,
                "start_char":self.start_char,"end_char":self.end_char,"chunk_id":self.chunk_id}
class EmbeddingProvider(Protocol):
    @property
    def model_id(self)->str: ...
    @property
    def model_sha256(self)->str: ...
    def embed(self,texts:Sequence[str])->Sequence[Sequence[float]]: ...
class VectorIndex(Protocol):
    def upsert(self,chunk_ids:Sequence[str],vectors:Sequence[Sequence[float]],metadata:Sequence[dict[str,Any]])->None: ...
    def search(self,vector:Sequence[float],limit:int,filters:dict[str,Any]|None=None)->Sequence[dict[str,Any]]: ...
def chunk_document(document:DocumentRecord,max_chars:int=1200,overlap_chars:int=160)->tuple[ChunkRecord,...]:
    if max_chars<64: raise ValueError("max_chars_must_be_at_least_64")
    if overlap_chars<0 or overlap_chars>=max_chars: raise ValueError("overlap_must_be_non_negative_and_less_than_max_chars")
    if not document.text:return ()
    docid=sha256((document.source_name+"\0"+document.content_sha256).encode()).hexdigest()
    chunks=[]; start=0; text=document.text
    while start<len(text):
        end=min(start+max_chars,len(text))
        if end<len(text):
            boundary=max(text.rfind(" ",start+max_chars//2,end),text.rfind("\n",start+max_chars//2,end))
            if boundary>start:end=boundary
        raw=text[start:end]; body=raw.strip()
        if body:
            left=start+len(raw)-len(raw.lstrip()); right=start+len(raw.rstrip()); i=len(chunks)
            ident="\0".join((docid,CHUNKER_VERSION,str(i),str(left),str(right),body))
            chunks.append(ChunkRecord(sha256(ident.encode()).hexdigest(),docid,document.source_name,
                document.content_sha256,i,left,right,CHUNKER_VERSION,body))
        if end>=len(text):break
        next_start=max(start+1,end-overlap_chars)
        if next_start < len(text) and not text[next_start].isspace():
            boundary=re.search(r"\\s",text[next_start:])
            if boundary: next_start += boundary.start()+1
        start=next_start
    return tuple(chunks)
def _tokens(value:str)->list[str]:return [t.casefold() for t in _TOKEN.findall(value)]
class KnowledgeStore:
    """Persistent local SQLite corpus with deterministic BM25 lexical retrieval."""
    def __init__(self,path:str|Path,ledger:EvidenceLedger|None=None)->None:
        self.path=Path(path); self.path.parent.mkdir(parents=True,exist_ok=True)
        self._db=sqlite3.connect(str(self.path)); self._db.row_factory=sqlite3.Row
        self._db.execute("PRAGMA foreign_keys=ON"); self._db.execute("PRAGMA journal_mode=WAL")
        self._db.executescript("""
        CREATE TABLE IF NOT EXISTS documents(document_id TEXT PRIMARY KEY,source_name TEXT NOT NULL,
          source_sha256 TEXT NOT NULL,media_type TEXT NOT NULL,byte_length INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS chunks(chunk_id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
          chunk_index INTEGER NOT NULL,start_char INTEGER NOT NULL,end_char INTEGER NOT NULL,
          chunker_version TEXT NOT NULL,text TEXT NOT NULL,
          UNIQUE(document_id,chunker_version,chunk_index));
        CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);
        """)
        self._ledger=ledger
    def close(self)->None:self._db.close()
    def __enter__(self)->"KnowledgeStore":return self
    def __exit__(self,*_:object)->None:self.close()
    def ingest(self,document:DocumentRecord,max_chars:int=1200,overlap_chars:int=160)->dict[str,Any]:
        if sha256(document.text.encode("utf-8")).hexdigest()!=document.content_sha256:
            raise ValueError("document_content_digest_mismatch")
        chunks=chunk_document(document,max_chars,overlap_chars)
        docid=sha256((document.source_name+"\0"+document.content_sha256).encode()).hexdigest()
        with self._db:
            self._db.execute("""INSERT INTO documents VALUES(?,?,?,?,?) ON CONFLICT(document_id)
              DO UPDATE SET source_name=excluded.source_name,media_type=excluded.media_type,
              byte_length=excluded.byte_length""",(docid,document.source_name,document.content_sha256,
              document.media_type,document.byte_length))
            self._db.execute("DELETE FROM chunks WHERE document_id=?",(docid,))
            self._db.executemany("INSERT INTO chunks VALUES(?,?,?,?,?,?,?)",
              [(c.chunk_id,c.document_id,c.chunk_index,c.start_char,c.end_char,c.chunker_version,c.text) for c in chunks])
        receipt={"document_id":docid,"source_name":document.source_name,"source_sha256":document.content_sha256,
          "chunk_count":len(chunks),"chunker_version":CHUNKER_VERSION,"chunk_ids":[c.chunk_id for c in chunks]}
        if self._ledger:self._ledger.append({"kind":"knowledge_document_ingested",**receipt})
        return receipt
    def search(self,query:str,limit:int=5)->tuple[RetrievedChunk,...]:
        if not isinstance(query,str) or not query.strip():raise ValueError("query_is_required")
        if not isinstance(limit,int) or isinstance(limit,bool) or not 1<=limit<=100:
            raise ValueError("limit_must_be_between_1_and_100")
        terms=sorted(set(_tokens(query)))
        if not terms:return ()
        rows=self._db.execute("""SELECT c.chunk_id,c.start_char,c.end_char,c.text,d.source_name,d.source_sha256
          FROM chunks c JOIN documents d USING(document_id) ORDER BY c.chunk_id""").fetchall()
        if not rows:return ()
        toks=[_tokens(r["text"]) for r in rows]; lengths=[len(t) for t in toks]
        avg=sum(lengths)/len(lengths) or 1.0; df={q:sum(q in set(t) for t in toks) for q in terms}
        result=[]; total=len(rows); k1=1.2; b=0.75
        for row,words,length in zip(rows,toks,lengths):
            score=0.0
            for term in terms:
                freq=words.count(term)
                if freq:
                    idf=math.log(1+(total-df[term]+0.5)/(df[term]+0.5))
                    score+=idf*(freq*(k1+1))/(freq+k1*(1-b+b*length/avg))
            if score>0:result.append(RetrievedChunk(row["chunk_id"],row["source_name"],row["source_sha256"],
              row["start_char"],row["end_char"],row["text"],score))
        result.sort(key=lambda x:(-x.score,x.chunk_id)); return tuple(result[:limit])
    def counts(self)->dict[str,int]:
        return {"documents":int(self._db.execute("SELECT COUNT(*) FROM documents").fetchone()[0]),
                "chunks":int(self._db.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])}
