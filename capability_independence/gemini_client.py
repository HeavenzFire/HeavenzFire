"""Explicit opt-in Google GenAI fallback; imported only when selected."""
from __future__ import annotations
import hashlib, os
from typing import Sequence
class GeminiFallbackClient:
    def __init__(self,api_key=None,model="gemini-embedding-001",dimensions=768):
        key=api_key or os.environ.get("GEMINI_API_KEY")
        if not key: raise RuntimeError("cloud_fallback_requested_but_GEMINI_API_KEY_is_missing")
        if dimensions<1: raise ValueError("embedding_dimensions_must_be_positive")
        try: from google import genai
        except ImportError as exc: raise RuntimeError("install requirements-knowledge-cloud.txt") from exc
        self._client=genai.Client(api_key=key); self.model=model; self.dimensions=dimensions
        self._digest=hashlib.sha256(("google-genai:"+model+":embedding-v1:"+str(dimensions)).encode()).hexdigest()
    @property
    def model_id(self): return "google-genai/"+self.model
    @property
    def model_sha256(self): return self._digest
    def embed(self,texts:Sequence[str]):
        if not texts:return ()
        response=self._client.models.embed_content(model=self.model,contents=list(texts),config={"output_dimensionality":self.dimensions})
        rows=getattr(response,"embeddings",None) or []
        vectors=tuple(tuple(float(x) for x in row.values) for row in rows)
        if len(vectors)!=len(texts) or any(len(v)!=self.dimensions for v in vectors): raise RuntimeError("gemini_embedding_response_dimensions_invalid")
        return vectors
    def chat(self,prompt):
        response=self._client.models.generate_content(model="gemini-2.5-flash",contents=prompt)
        value=getattr(response,"text",None)
        if not isinstance(value,str) or not value.strip(): raise RuntimeError("gemini_response_empty")
        return value
