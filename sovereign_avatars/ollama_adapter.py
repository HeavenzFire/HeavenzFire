"""Minimal local Ollama adapter. Network transport is injected; no remote fallback."""
from .telemetry_guard import require_local_endpoint

class OllamaAdapter:
    def __init__(self, base_url: str, transport=None):
        self.base_url = require_local_endpoint(base_url).rstrip("/")
        self.transport = transport

    def infer(self, model: str, prompt: str):
        if self.transport is None:
            raise RuntimeError("STUB: local transport not configured")
        # A transport exception propagates. There is deliberately no cloud fallback.
        return self.transport(self.base_url, model, prompt)
