from __future__ import annotations
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(importlib.util.find_spec("fastmcp"), "FastMCP runtime dependency is not installed")
class KnowledgeMcpLaunchTests(unittest.TestCase):
    def test_stdio_handshake_and_tools_discovery_use_a_real_child_process(self):
        with tempfile.TemporaryDirectory(prefix="heavenzfire-knowledge-mcp-") as temporary:
            data = Path(temporary) / "data"
            data.mkdir()
            env = os.environ.copy()
            env.update({
                "HEAVENZFIRE_CORPUS_ROOT": str(Path(temporary) / "corpus"),
                "HEAVENZFIRE_KNOWLEDGE_DB": str(data / "knowledge.sqlite3"),
                "HEAVENZFIRE_EVIDENCE_LEDGER": str(data / "knowledge-ledger.jsonl"),
                "HEAVENZFIRE_CLOUD_FALLBACK": "0",
                "HF_PYTHON_COMMAND": sys.executable,
                "QDRANT_URL": "http://127.0.0.1:6333",
                "LLAMA_BASE_URL": "http://127.0.0.1:8080",
                "LLAMA_MODEL": "test-local-model",
                "OLLAMA_BASE_URL": "http://127.0.0.1:11434",
            })
            env.pop("GEMINI_API_KEY", None)
            requests = [
                {
                    "jsonrpc": "2.0", "id": 1, "method": "initialize",
                    "params": {
                        "protocolVersion": "2024-11-05", "capabilities": {},
                        "clientInfo": {"name": "heavenzfire-launch-smoke", "version": "1.0.0"},
                    },
                },
                {"jsonrpc": "2.0", "method": "notifications/initialized"},
                {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
            ]
            completed = subprocess.run(
                ["node", "tools/mcp-launcher.cjs", "knowledge"],
                cwd=ROOT, env=env,
                input="".join(json.dumps(message) + "\n" for message in requests),
                capture_output=True, text=True, timeout=25, check=False,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            responses = {}
            for line in completed.stdout.splitlines():
                try:
                    message = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(message, dict) and "id" in message:
                    responses[message["id"]] = message
            self.assertIn(1, responses, completed.stdout + completed.stderr)
            self.assertIn("result", responses[1], completed.stdout + completed.stderr)
            self.assertIn(2, responses, completed.stdout + completed.stderr)
            names = {tool["name"] for tool in responses[2]["result"]["tools"]}
            self.assertEqual(len(names), 9)
            self.assertEqual(names, {
                "ingest_document", "ingest_browser_evidence", "ingest_browser_evidence_records",
                "retrieve_context", "answer_with_citations", "verify_evidence_receipts",
                "measure_local_capacity", "evaluate_retrieval_metrics", "summarize_evidence_ledger_with_duckdb",
            })


if __name__ == "__main__":
    unittest.main()
