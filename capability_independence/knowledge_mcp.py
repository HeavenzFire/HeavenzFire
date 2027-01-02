"""FastMCP server entrypoint; stdio default, loopback HTTP/SSE opt-in."""
from __future__ import annotations
import json, os

def create_server():
    try:
        from fastmcp import FastMCP
    except ImportError as exc:
        raise RuntimeError("install requirements-knowledge.txt for FastMCP") from exc
    from .knowledge_service import KnowledgeService
    from .knowledge_capacity import capacity_snapshot
    from .knowledge_evaluation import duckdb_ledger_summary, evaluate_retrieval
    from .knowledge_receipts import build_evidence_receipt
    service=KnowledgeService(os.getenv("HEAVENZFIRE_CORPUS_ROOT","./knowledge_corpus"),
      os.getenv("HEAVENZFIRE_KNOWLEDGE_DB","./data/knowledge.sqlite3"),
      os.getenv("HEAVENZFIRE_EVIDENCE_LEDGER","./data/knowledge-ledger.jsonl"),
      qdrant_url=os.getenv("QDRANT_URL","http://127.0.0.1:6333"),
      llama_url=os.getenv("LLAMA_BASE_URL","http://127.0.0.1:8080"),
      llama_model=os.getenv("LLAMA_MODEL","local"),
      llama_model_sha256=os.getenv("LLAMA_MODEL_SHA256",""),
      cloud_enabled=os.getenv("HEAVENZFIRE_CLOUD_FALLBACK","0")=="1")
    server=FastMCP("heavenzfire-knowledge")
    @server.tool()
    def ingest_document(relative_path:str,max_chars:int=1200,overlap_chars:int=160)->str:
        """Ingest one file beneath the configured corpus root; Docling is optional."""
        return json.dumps(service.ingest_document(relative_path,max_chars,overlap_chars),ensure_ascii=False)
    @server.tool()
    def ingest_browser_evidence(relative_path:str)->str:
        """Ingest schema-only CDP evidence JSONL beneath the corpus root; rejects private or unknown fields."""
        return json.dumps(service.ingest_browser_evidence(relative_path),ensure_ascii=False)
    @server.tool()
    def ingest_browser_evidence_records(records:list[dict])->str:
        """Ingest schema-only CDP records returned by BrowserBridge; rejects private or unknown fields."""
        return json.dumps(service.ingest_browser_evidence_records(records),ensure_ascii=False)
    @server.tool()
    def retrieve_context(query:str,limit:int=5)->str:
        """Return lexical and available vector context with source spans and chunk IDs."""
        return json.dumps(service.retrieve_context(query,limit),ensure_ascii=False)
    @server.tool()
    def answer_with_citations(query:str,limit:int=5)->str:
        """Answer from retrieved untrusted text; persist linked model and citation receipts."""
        return json.dumps(service.answer_with_citations(query,limit),ensure_ascii=False)
    @server.tool()
    def verify_evidence_receipts()->str:
        """Independently verify the ledger, grounded inference receipts and SQLite citations."""
        return json.dumps(build_evidence_receipt(service.ledger_path,service.database),ensure_ascii=False)
    @server.tool()
    def measure_local_capacity()->str:
        """Measure loopback Qdrant, llama.cpp and configured Ollama services plus host capacity."""
        return json.dumps(capacity_snapshot(service.database,service.qdrant_url,service.llama_url,service.ollama_url),ensure_ascii=False)
    @server.tool()
    def evaluate_retrieval_metrics(rankings_json:str,relevant_json:str,k:int=10)->str:
        """Compute deterministic Precision/Recall, MRR and graded nDCG from supplied MTEB/BEIR-style rankings/qrels."""
        rankings=json.loads(rankings_json); relevant=json.loads(relevant_json)
        return json.dumps(evaluate_retrieval(rankings,relevant,k),ensure_ascii=False)
    @server.tool()
    def summarize_evidence_ledger_with_duckdb()->str:
        """Run optional in-memory DuckDB analytics over a verified local evidence ledger."""
        return json.dumps(duckdb_ledger_summary(service.ledger_path),ensure_ascii=False)
    return server,service

def main():
    server,service=create_server()
    transport=os.getenv("HEAVENZFIRE_MCP_TRANSPORT","stdio").casefold()
    try:
        if transport=="stdio":
            server.run(transport="stdio")
        elif transport in {"http","streamable-http","sse"}:
            host=os.getenv("HEAVENZFIRE_MCP_HOST","127.0.0.1")
            if host not in {"127.0.0.1","localhost","::1"}:
                raise ValueError("MCP_HTTP_HOST_must_be_loopback")
            server.run(transport="sse" if transport=="sse" else "http",
                       host=host,port=int(os.getenv("HEAVENZFIRE_MCP_PORT","8765")))
        else:
            raise ValueError("MCP_TRANSPORT_must_be_stdio_sse_or_streamable_http")
    finally:
        service.close()
if __name__=="__main__":
    main()
