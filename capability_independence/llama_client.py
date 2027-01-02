"""Loopback-only llama.cpp OpenAI-compatible client; stdlib-only."""
from __future__ import annotations
import json, math, re
from typing import Any, Sequence
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
_LOCAL={"127.0.0.1","localhost","::1"}
class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args:Any,**kwargs:Any)->None: return None
class LlamaCppClient:
    def __init__(self,base_url="http://127.0.0.1:8080",model="local",model_sha256="",timeout=30.0):
        p=urlsplit(base_url)
        if p.scheme!="http" or p.hostname not in _LOCAL or not p.port or p.username or p.password or p.query or p.fragment or p.path not in ("","/"):
            raise ValueError("llama_endpoint_must_be_plain_http_loopback")
        if not model.strip(): raise ValueError("llama_model_id_required")
        if not re.fullmatch(r"[0-9a-f]{64}",model_sha256): raise ValueError("LLAMA_MODEL_SHA256_must_be_64_lowercase_hex")
        self.base_url=base_url.rstrip("/"); self.model=model; self._digest=model_sha256; self.timeout=timeout
    @property
    def model_id(self): return self.model
    @property
    def model_sha256(self): return self._digest
    def _request(self,method,path,payload=None):
        data=None if payload is None else json.dumps(payload,allow_nan=False).encode()
        req=Request(self.base_url+path,data=data,method=method,headers={"Accept":"application/json","Content-Type":"application/json"})
        try:
            with build_opener(ProxyHandler({}),_NoRedirect()).open(req,timeout=min(max(self.timeout,.2),120)) as r:
                status=int(r.status); raw=r.read(4_000_001)
        except HTTPError as e:
            status=e.code; raw=e.read(4_000_001)
            if status not in (200,503): raise RuntimeError(f"llama_http_error:{status}") from None
        except (URLError,OSError,TimeoutError) as e: raise RuntimeError(f"llama_unavailable:{type(e).__name__}") from None
        if len(raw)>4_000_000: raise RuntimeError("llama_response_too_large")
        if status==503: return status,None
        if status!=200: raise RuntimeError(f"llama_unexpected_status:{status}")
        if not raw:return status,None
        try: obj=json.loads(raw)
        except (ValueError,UnicodeDecodeError): raise RuntimeError("llama_invalid_json") from None
        if not isinstance(obj,dict): raise RuntimeError("llama_response_not_object")
        return status,obj
    def health(self):
        status,_=self._request("GET","/health"); return {"available":status==200,"status":status,"lane":"local_llama_cpp"}
    def chat(self,messages:Sequence[dict[str,str]],temperature:float=0.0):
        _,obj=self._request("POST","/v1/chat/completions",{"model":self.model,"messages":list(messages),"temperature":temperature})
        try: result=obj["choices"][0]["message"]["content"]
        except (KeyError,IndexError,TypeError): raise RuntimeError("llama_chat_response_missing_content") from None
        if not isinstance(result,str) or not result.strip(): raise RuntimeError("llama_chat_empty_content")
        return result
    def embed(self,texts:Sequence[str]):
        if not texts:return ()
        _,obj=self._request("POST","/v1/embeddings",{"model":self.model,"input":list(texts)})
        try: vectors=tuple(tuple(float(x) for x in row["embedding"]) for row in obj["data"])
        except (KeyError,TypeError,ValueError): raise RuntimeError("llama_embedding_response_invalid") from None
        if len(vectors)!=len(texts) or not vectors or len({len(v) for v in vectors})!=1 or not all(math.isfinite(x) for v in vectors for x in v):
            raise RuntimeError("llama_embedding_dimensions_or_values_invalid")
        return vectors

    def rerank(self,query:str,documents:Sequence[str]):
        if not query.strip() or not documents or any(not isinstance(x,str) or not x.strip() for x in documents):
            raise ValueError("rerank_query_and_documents_required")
        _,obj=self._request("POST","/v1/rerank",{"model":self.model,"query":query,"documents":list(documents)})
        rows=(obj or {}).get("results")
        if not isinstance(rows,list): raise RuntimeError("llama_rerank_response_invalid")
        return tuple(rows)
