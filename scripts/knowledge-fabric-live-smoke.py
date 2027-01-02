"""Live canary + separate-process persistence smoke test; requires local llama.cpp and Qdrant."""
from __future__ import annotations
import json, os, subprocess, sys
from pathlib import Path
from capability_independence.knowledge_service import KnowledgeService

def make_service(root):
    return KnowledgeService(root,os.getenv("HEAVENZFIRE_KNOWLEDGE_DB","./data/knowledge.sqlite3"),
      os.getenv("HEAVENZFIRE_EVIDENCE_LEDGER","./data/knowledge-ledger.jsonl"),
      os.getenv("QDRANT_URL","http://127.0.0.1:6333"),os.getenv("LLAMA_BASE_URL","http://127.0.0.1:8080"),
      os.getenv("LLAMA_MODEL","local-embedding-and-chat"),os.getenv("LLAMA_MODEL_SHA256",""),
      os.getenv("HEAVENZFIRE_CLOUD_FALLBACK","0")=="1")

def verify_after_restart(root):
    service=make_service(root)
    try:
        found=service.retrieve_context("copper heron amber stars",5)
        assert any("17 amber stars" in item["text"] and item["lane"].startswith("vector") for item in found),found
        assert service.ledger.verify()
        print(json.dumps({"stage":"separate_process_restart","matches":len(found),
                          "ledger_records":service.ledger.count(),"ledger_valid":True},indent=2))
    finally:
        service.close()

def main():
    root=Path(os.getenv("HEAVENZFIRE_CORPUS_ROOT","./knowledge_corpus")).resolve()
    root.mkdir(parents=True,exist_ok=True)
    if sys.argv[1:]==["--verify-only"]:
        verify_after_restart(root)
        return
    canary=root/"heavenzfire-live-canary.txt"
    canary.write_text("CANARY_FACT: The copper heron remembers 17 amber stars.",encoding="utf-8")
    service=make_service(root)
    try:
        receipt=service.ingest_document(canary.name)
        assert receipt["chunk_count"]>=1,receipt
        assert receipt["vector_index"]["status"]=="indexed",receipt["vector_index"]
        found=service.retrieve_context("copper heron amber stars",5)
        assert any("17 amber stars" in item["text"] and item["lane"].startswith("vector") for item in found),found
        assert service.ledger.verify()
        print(json.dumps({"stage":"ingested_before_restart","receipt":receipt,
                          "matches":len(found),"ledger_valid":True},indent=2))
    finally:
        service.close()
    try:
        subprocess.run([sys.executable,str(Path(__file__).resolve()),"--verify-only"],
                       check=True,env=os.environ.copy())
    finally:
        canary.unlink(missing_ok=True)
if __name__=="__main__":
    main()
