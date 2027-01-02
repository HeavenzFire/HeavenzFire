"""Provider/model/dimension-isolated Qdrant Query API adapter."""
from __future__ import annotations
import hashlib, re
from typing import Any
from .knowledge import QdrantVectorIndex
def collection_for(provider_id:str,model_id:str,dimensions:int)->str:
    if not provider_id.strip() or not model_id.strip() or dimensions<1: raise ValueError("provider_model_and_positive_dimensions_required")
    slug=re.sub(r"[^a-z0-9]+","-",provider_id.casefold()).strip("-")[:12] or "provider"
    fingerprint=hashlib.sha256(f"{provider_id}\0{model_id}\0{dimensions}".encode()).hexdigest()[:16]
    return f"hf-{slug}-{fingerprint}"
class QdrantStore:
    def __init__(self,base_url,provider_id,model_id,dimensions,timeout_seconds=5.0):
        self.collection=collection_for(provider_id,model_id,dimensions); self.model_id=model_id
        self.index=QdrantVectorIndex(base_url,self.collection,dimensions,timeout_seconds)
    def ensure(self): return self.index.ensure_collection()
    def upsert(self,chunk_ids,vectors,metadata):
        if any(item.get("embedding_model_id")!=self.model_id for item in metadata):
            raise ValueError("embedding_model_collection_namespace_mismatch")
        self.index.upsert(chunk_ids,vectors,metadata)
    def query_points(self,vector,limit=5,filters:dict[str,Any]|None=None):
        """REST Query API endpoint, counterpart of qdrant-client query_points()."""
        return self.index.query_points(vector,limit,filters)
