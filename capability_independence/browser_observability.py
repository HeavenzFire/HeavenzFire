"""Normalize and persist metadata-only browser observations."""
from __future__ import annotations
import json
from urllib.parse import urlsplit
from typing import Any
_TYPES={"document","script","stylesheet","image","font","fetch","xmlhttprequest","other","iframe","beacon","websocket"}
def _bounded_int(value:Any,name:str,maximum:int=10**12)->int|None:
    if value is None:return None
    if isinstance(value,bool) or not isinstance(value,int) or value<0 or value>maximum: raise ValueError("invalid_"+name)
    return value
def normalize_browser_observation(observation:dict[str,Any])->dict[str,Any]:
    if not isinstance(observation,dict):raise TypeError("browser_observation_must_be_object")
    allowed={"tabId","origin","title","observedAt","document","storage","resources"}
    if set(observation)-allowed:raise ValueError("browser_observation_contains_unknown_fields")
    tab_id=_bounded_int(observation.get("tabId"),"tab_id",2**31-1)
    if tab_id is None:raise ValueError("tab_id_required")
    raw=observation.get("origin")
    if not isinstance(raw,str) or len(raw)>2048:raise ValueError("origin_required")
    parsed=urlsplit(raw)
    if parsed.scheme not in {"http","https"} or not parsed.hostname or parsed.username or parsed.password:raise ValueError("origin_must_be_credential_free_http_or_https")
    if parsed.path not in {"","/"} or parsed.query or parsed.fragment:raise ValueError("origin_must_not_contain_path_query_or_fragment")
    origin=f"{parsed.scheme}://{parsed.netloc}"
    title=observation.get("title",""); observed=observation.get("observedAt","")
    if not isinstance(title,str) or len(title)>500:raise ValueError("invalid_title")
    if not isinstance(observed,str) or len(observed)>64:raise ValueError("invalid_observed_at")
    doc=observation.get("document",{}); storage=observation.get("storage",{}); resources=observation.get("resources",{})
    if not all(isinstance(x,dict) for x in (doc,storage,resources)):raise ValueError("observation_sections_must_be_objects")
    if set(doc)-{"readyState","visibilityState"}:raise ValueError("unknown_document_metadata")
    if set(storage)-{"usageBytes","quotaBytes","indexedDbCount","serviceWorkerCount","serviceWorkerControlled"}:raise ValueError("unknown_storage_metadata")
    if set(resources)-{"byType"}:raise ValueError("unknown_resource_metadata")
    ready=doc.get("readyState","unknown"); visibility=doc.get("visibilityState","unknown")
    if ready not in {"loading","interactive","complete","unknown"}:raise ValueError("invalid_document_ready_state")
    if visibility not in {"visible","hidden","prerender","unknown"}:raise ValueError("invalid_document_visibility")
    clean_storage={"usageBytes":_bounded_int(storage.get("usageBytes"),"storage_usage"),"quotaBytes":_bounded_int(storage.get("quotaBytes"),"storage_quota"),"indexedDbCount":_bounded_int(storage.get("indexedDbCount"),"indexeddb_count",10000),"serviceWorkerCount":_bounded_int(storage.get("serviceWorkerCount"),"service_worker_count",10000),"serviceWorkerControlled":storage.get("serviceWorkerControlled") is True}
    if clean_storage["usageBytes"] is not None and clean_storage["quotaBytes"] is not None and clean_storage["usageBytes"]>clean_storage["quotaBytes"]:raise ValueError("storage_usage_exceeds_quota")
    items=resources.get("byType",[])
    if not isinstance(items,list) or len(items)>16:raise ValueError("invalid_resource_type_list")
    clean_types=[]; seen=set()
    for item in items:
        if not isinstance(item,dict) or set(item)-{"type","count","durationMs"}:raise ValueError("invalid_resource_type_entry")
        kind=item.get("type")
        if kind not in _TYPES or kind in seen:raise ValueError("invalid_or_duplicate_resource_type")
        seen.add(kind); clean_types.append({"type":kind,"count":_bounded_int(item.get("count"),"resource_count",10**9) or 0,"durationMs":_bounded_int(item.get("durationMs"),"resource_duration") or 0})
    clean={"schema":"heavenzfire.browser-observation.v1","origin":origin,"title":title,"observed_at":observed,"tab_id":tab_id,"document":{"ready_state":ready,"visibility_state":visibility},"storage":clean_storage,"resources":{"by_type":clean_types},"collection_policy":"metadata_only_no_content_or_credentials"}
    serialized=json.dumps(clean,sort_keys=True,ensure_ascii=False,separators=(",",":"))
    return {"source_name":"browser-observations/"+parsed.hostname.lower()+"/tab-"+str(tab_id)+".json","content":serialized,"metadata":clean}
def ingest_browser_observation(service:Any,observation:dict[str,Any])->dict[str,Any]:
    from .ingest import ingest_text
    normalized=normalize_browser_observation(observation); document=ingest_text(normalized["source_name"],normalized["content"])
    receipt=service.store.ingest(document)
    service.ledger.append({"kind":"browser_observation_ingested","source_name":normalized["source_name"],"source_sha256":document.content_sha256,"origin":normalized["metadata"]["origin"],"tab_id":normalized["metadata"]["tab_id"],"policy":normalized["metadata"]["collection_policy"]})
    return {"receipt":receipt,"metadata":normalized["metadata"],"vector_index":"not_requested"}
