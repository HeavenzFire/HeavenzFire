"""Digest-pinned local Ollama chat client; stdlib transport is shared with knowledge adapters."""
from __future__ import annotations

import re
from typing import Any, Sequence

from .knowledge import _local_json_request, _validate_local_base


class OllamaChatClient:
    """Loopback-only Ollama /api/chat client with live manifest digest verification."""

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:11434",
        model: str = "qwen2.5:0.5b",
        model_sha256: str | None = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        self.base_url = _validate_local_base(base_url)
        if not isinstance(model, str) or not model.strip():
            raise ValueError("ollama_chat_model_id_is_required")
        if model_sha256 and not re.fullmatch(r"[0-9a-f]{64}", model_sha256):
            raise ValueError("ollama_chat_model_sha256_must_be_64_lowercase_hex")
        self._model = model.strip()
        self._expected_digest = model_sha256 or None
        self._digest = model_sha256 or ""
        self.timeout_seconds = timeout_seconds

    @property
    def model_id(self) -> str:
        return "ollama/" + self._model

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
            if name != self._model:
                continue
            if not re.fullmatch(r"[0-9a-f]{64}", digest):
                raise RuntimeError("ollama_chat_manifest_digest_invalid")
            if self._expected_digest and digest != self._expected_digest:
                raise RuntimeError("ollama_chat_manifest_digest_mismatch")
            if self._expected_digest is None:
                self._expected_digest = digest
            self._digest = digest
            return True
        raise RuntimeError("ollama_chat_model_missing_from_manifest")

    def health(self) -> dict[str, Any]:
        try:
            self.verify_model_digest()
            return {
                "available": True,
                "status": 200,
                "lane": "local_ollama",
                "model_id": self.model_id,
                "model_sha256": self.model_sha256,
            }
        except Exception as exc:
            return {
                "available": False,
                "status": None,
                "lane": "local_ollama",
                "error": type(exc).__name__,
            }

    def chat(self, messages: Sequence[dict[str, str]]) -> str:
        if not messages or any(
            not isinstance(item, dict)
            or not isinstance(item.get("role"), str)
            or not item["role"].strip()
            or not isinstance(item.get("content"), str)
            or not item["content"].strip()
            for item in messages
        ):
            raise ValueError("ollama_chat_messages_must_have_role_and_content")
        self.verify_model_digest()
        _, response = _local_json_request(
            "POST",
            self.base_url + "/api/chat",
            {
                "model": self._model,
                "messages": list(messages),
                "stream": False,
                "options": {"temperature": 0.0},
            },
            self.timeout_seconds,
            (200,),
        )
        message = response.get("message") if response else None
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("ollama_chat_response_missing_content")
        if response.get("done") is False:
            raise RuntimeError("ollama_chat_response_not_complete")
        return content
