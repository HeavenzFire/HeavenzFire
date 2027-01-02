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
            boundary=re.search(r"\s",text[next_start:])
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
    def get_chunk(self,chunk_id:str)->RetrievedChunk|None:
        """Resolve a Qdrant hit against the authoritative local chunk store."""
        row=self._db.execute("""SELECT c.chunk_id,c.start_char,c.end_char,c.text,d.source_name,d.source_sha256
          FROM chunks c JOIN documents d USING(document_id) WHERE c.chunk_id=?""",(chunk_id,)).fetchone()
        if row is None: return None
        return RetrievedChunk(row["chunk_id"],row["source_name"],row["source_sha256"],
            row["start_char"],row["end_char"],row["text"],0.0)


# Local model and vector-store adapters. These clients reject non-loopback URLs and
# never follow redirects or use configured HTTP proxies.
import json
import re
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req: Request, fp: Any, code: int,
                         msg: str, headers: Any, newurl: str) -> None:
        return None

def _validate_local_base(url: str) -> str:
    parsed = urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname not in _LOCAL_HOSTS:
        raise ValueError("only_plain_http_loopback_services_are_allowed")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("service_url_credentials_query_and_fragment_are_forbidden")
    if not parsed.port:
        raise ValueError("service_port_is_required")
    if parsed.path not in ("", "/"):
        raise ValueError("service_base_url_must_not_contain_a_path")
    return url.rstrip("/")

def _local_json_request(method: str, url: str, payload: dict[str, Any] | None = None,
                        timeout_seconds: float = 5.0,
                        allowed_status: tuple[int, ...] = (200, 201)) -> tuple[int, dict[str, Any] | None]:
    data = None if payload is None else json.dumps(payload, allow_nan=False).encode("utf-8")
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = Request(url, data=data, headers=headers, method=method)
    opener = build_opener(ProxyHandler({}), _NoRedirect())
    try:
        with opener.open(request, timeout=max(0.1, min(float(timeout_seconds), 15.0))) as response:
            status = int(response.status)
            raw = response.read(4_000_001)
    except HTTPError as exc:
        if exc.code not in allowed_status:
            raise RuntimeError(f"local_service_http_error:{exc.code}") from None
        raw = exc.read(4_000_001)
        status = exc.code
    except (URLError, OSError, TimeoutError) as exc:
        raise RuntimeError(f"local_service_unavailable:{type(exc).__name__}") from None
    if len(raw) > 4_000_000:
        raise RuntimeError("local_service_response_exceeds_4mb")
    if status not in allowed_status:
        raise RuntimeError(f"local_service_unexpected_status:{status}")
    if not raw:
        return status, None
    try:
        result = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise RuntimeError("local_service_returned_invalid_json") from None
    if not isinstance(result, dict):
        raise RuntimeError("local_service_json_must_be_an_object")
    return status, result

class OllamaEmbeddingProvider:
    """Real Ollama /api/embed client restricted to a local loopback service."""
    def __init__(self, base_url: str, model: str, model_sha256: str,
                 timeout_seconds: float = 15.0) -> None:
        self.base_url = _validate_local_base(base_url)
        if not model.strip():
            raise ValueError("embedding_model_id_is_required")
        if not re.fullmatch(r"[0-9a-f]{64}", model_sha256):
            raise ValueError("embedding_model_sha256_must_be_64_lowercase_hex")
        self._model = model
        self._digest = model_sha256
        self.timeout_seconds = timeout_seconds

    @property
    def model_id(self) -> str:
        return self._model

    @property
    def model_sha256(self) -> str:
        return self._digest

    def verify_model_digest(self) -> bool:
        _, response = _local_json_request(
            "GET", self.base_url + "/api/tags", timeout_seconds=self.timeout_seconds,
        )
        models = response.get("models", []) if response else []
        for item in models:
            if not isinstance(item, dict):
                continue
            name = item.get("name") or item.get("model")
            digest = str(item.get("digest", "")).removeprefix("sha256:")
            if name == self._model and digest == self._digest:
                return True
        raise RuntimeError("ollama_model_missing_or_manifest_digest_mismatch")

    def embed(self, texts: Sequence[str]) -> tuple[tuple[float, ...], ...]:
        if not texts or any(not isinstance(item, str) or not item.strip() for item in texts):
            raise ValueError("embedding_inputs_must_be_non_empty_texts")
        self.verify_model_digest()
        _, response = _local_json_request(
            "POST", self.base_url + "/api/embed",
            {"model": self._model, "input": list(texts)}, self.timeout_seconds,
        )
        vectors = response.get("embeddings") if response else None
        if not isinstance(vectors, list) or len(vectors) != len(texts):
            raise RuntimeError("ollama_embedding_response_count_mismatch")
        normalized: list[tuple[float, ...]] = []
        dimension: int | None = None
        for vector in vectors:
            if not isinstance(vector, list) or not vector:
                raise RuntimeError("ollama_embedding_vector_is_empty_or_invalid")
            values = tuple(float(value) for value in vector)
            if not all(math.isfinite(value) for value in values):
                raise RuntimeError("ollama_embedding_contains_non_finite_values")
            if dimension is None:
                dimension = len(values)
            elif len(values) != dimension:
                raise RuntimeError("ollama_embedding_dimensions_are_inconsistent")
            normalized.append(values)
        return tuple(normalized)

class QdrantVectorIndex:
    """Local-only Qdrant REST adapter with deterministic UUIDs for SHA-256 chunk IDs."""
    def __init__(self, base_url: str, collection: str, vector_size: int,
                 timeout_seconds: float = 5.0) -> None:
        self.base_url = _validate_local_base(base_url)
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", collection):
            raise ValueError("invalid_qdrant_collection_name")
        if not isinstance(vector_size, int) or isinstance(vector_size, bool) or vector_size < 1:
            raise ValueError("qdrant_vector_size_must_be_positive")
        self.collection = collection
        self.vector_size = vector_size
        self.timeout_seconds = timeout_seconds

    def _url(self, suffix: str) -> str:
        return f"{self.base_url}/collections/{self.collection}{suffix}"

    def ensure_collection(self) -> bool:
        status, _ = _local_json_request("GET", self._url(""), timeout_seconds=self.timeout_seconds,
                                        allowed_status=(200, 404))
        if status == 200:
            return False
        _local_json_request("PUT", self._url(""), {
            "vectors": {"size": self.vector_size, "distance": "Cosine"}
        }, self.timeout_seconds, (200, 201))
        return True

    def upsert(self, chunk_ids: Sequence[str], vectors: Sequence[Sequence[float]],
               metadata: Sequence[dict[str, Any]]) -> None:
        if not (len(chunk_ids) == len(vectors) == len(metadata)):
            raise ValueError("qdrant_upsert_input_lengths_must_match")
        points = []
        for chunk_id, vector, payload in zip(chunk_ids, vectors, metadata):
            if not re.fullmatch(r"[0-9a-f]{64}", chunk_id):
                raise ValueError("chunk_id_must_be_sha256_hex")
            values = [float(value) for value in vector]
            if len(values) != self.vector_size or not all(math.isfinite(v) for v in values):
                raise ValueError("qdrant_vector_dimension_or_value_invalid")
            if not isinstance(payload, dict):
                raise ValueError("qdrant_payload_must_be_an_object")
            required = ("source_name", "source_sha256", "start_char", "end_char",
                        "chunker_version", "embedding_model_id", "embedding_model_sha256")
            if any(key not in payload for key in required):
                raise ValueError("qdrant_payload_missing_provenance")
            if not re.fullmatch(r"[0-9a-f]{64}", str(payload["source_sha256"])):
                raise ValueError("qdrant_source_digest_invalid")
            if not re.fullmatch(r"[0-9a-f]{64}", str(payload["embedding_model_sha256"])):
                raise ValueError("qdrant_model_digest_invalid")
            if (not isinstance(payload["start_char"], int) or isinstance(payload["start_char"], bool)
                    or not isinstance(payload["end_char"], int) or isinstance(payload["end_char"], bool)
                    or payload["start_char"] < 0 or payload["end_char"] < payload["start_char"]):
                raise ValueError("qdrant_source_span_invalid")
            point_id = str(uuid.UUID(bytes=sha256(chunk_id.encode()).digest()[:16], version=5))
            points.append({"id": point_id, "vector": values,
                           "payload": {**payload, "chunk_id": chunk_id}})
        if points:
            _local_json_request("PUT", self._url("/points?wait=true"), {"points": points},
                                self.timeout_seconds, (200, 201))

    def query_points(self, vector: Sequence[float], limit: int,
                     filters: dict[str, Any] | None = None) -> tuple[dict[str, Any], ...]:
        values = [float(value) for value in vector]
        if len(values) != self.vector_size or not all(math.isfinite(v) for v in values):
            raise ValueError("qdrant_query_vector_dimension_or_value_invalid")
        if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= 100:
            raise ValueError("qdrant_limit_must_be_between_1_and_100")
        payload: dict[str, Any] = {"query": values, "limit": limit, "with_payload": True}
        if filters is not None:
            if not isinstance(filters, dict):
                raise ValueError("qdrant_filters_must_be_an_object")
            payload["filter"] = filters
        _, response = _local_json_request("POST", self._url("/points/query"), payload,
                                          self.timeout_seconds, (200,))
        result = response.get("result", {}) if response else {}
        points = result.get("points", []) if isinstance(result, dict) else []
        if not isinstance(points, list):
            raise RuntimeError("qdrant_query_points_response_invalid")
        return tuple(point for point in points if isinstance(point, dict))

    def search(self, vector: Sequence[float], limit: int,
               filters: dict[str, Any] | None = None) -> tuple[dict[str, Any], ...]:
        """Compatibility alias; requests still use the current Qdrant Query API."""
        return self.query_points(vector, limit, filters)

def index_chunks(chunks: Sequence[ChunkRecord], embedding: EmbeddingProvider,
                 index: VectorIndex) -> dict[str, Any]:
    """Embed and persist chunks while attaching source and model provenance."""
    if not chunks:
        return {"indexed_count": 0, "model_id": embedding.model_id,
                "model_sha256": embedding.model_sha256, "chunk_ids": []}
    vectors = embedding.embed([chunk.text for chunk in chunks])
    if len(vectors) != len(chunks):
        raise RuntimeError("embedding_provider_returned_wrong_vector_count")
    metadata = []
    for chunk in chunks:
        payload = chunk.to_dict()
        payload.update({"embedding_model_id": embedding.model_id,
                        "embedding_model_sha256": embedding.model_sha256})
        metadata.append(payload)
    index.upsert([chunk.chunk_id for chunk in chunks], vectors, metadata)
    return {"indexed_count": len(chunks), "model_id": embedding.model_id,
            "model_sha256": embedding.model_sha256,
            "chunk_ids": [chunk.chunk_id for chunk in chunks]}


def vector_search(query: str, embedding: EmbeddingProvider, index: VectorIndex,
                  limit: int = 5,
                  filters: dict[str, Any] | None = None) -> Sequence[dict[str, Any]]:
    """Run a real embedding request followed by the configured vector index search."""
    if not isinstance(query, str) or not query.strip():
        raise ValueError("query_is_required")
    if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= 100:
        raise ValueError("limit_must_be_between_1_and_100")
    vectors = embedding.embed([query])
    if len(vectors) != 1:
        raise RuntimeError("embedding_provider_returned_wrong_query_count")
    return index.search(vectors[0], limit, filters)
