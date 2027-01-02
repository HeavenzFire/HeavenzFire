"""Local-only capacity snapshot with explicit measured, unavailable and unknown states."""
from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .runtime import RuntimeEndpoint, probe_loopback, runtime_snapshot


def _loopback_endpoint(base_url: str, path: str) -> str:
    parsed = urlsplit(base_url)
    if (parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}
            or not parsed.port or parsed.username or parsed.password or parsed.query or parsed.fragment
            or parsed.path not in {"", "/"}):
        raise ValueError("capacity_services_must_use_plain_http_loopback")
    return f"http://{parsed.netloc}{path}"


def _memory_snapshot() -> dict[str, Any]:
    try:
        import psutil
    except ImportError:
        return {"status": "unknown", "reason": "optional_psutil_not_installed"}
    memory = psutil.virtual_memory()
    return {
        "status": "measured",
        "total_bytes": int(memory.total),
        "available_bytes": int(memory.available),
        "used_bytes": int(memory.used),
        "percent_used": float(memory.percent),
    }


def capacity_snapshot(
    database_path: str | Path = "./data/knowledge.sqlite3",
    qdrant_url: str = "http://127.0.0.1:6333",
    llama_url: str = "http://127.0.0.1:8080",
    ollama_url: str = "http://127.0.0.1:11434",
    timeout_seconds: float = 1.0,
) -> dict[str, Any]:
    """Measure local host capacity and live loopback services without egress."""
    database = Path(database_path).expanduser()
    disk_path = database.parent if database.parent.exists() else Path(".")
    try:
        disk = shutil.disk_usage(disk_path)
        disk_result: dict[str, Any] = {
            "status": "measured",
            "path": str(disk_path.resolve()),
            "total_bytes": int(disk.total),
            "used_bytes": int(disk.used),
            "free_bytes": int(disk.free),
        }
    except OSError as exc:
        disk_result = {"status": "unknown", "reason": type(exc).__name__}

    services = runtime_snapshot([
        RuntimeEndpoint("qdrant", _loopback_endpoint(qdrant_url, "/readyz"), frozenset({"vector_store"})),
        RuntimeEndpoint("llama_cpp", _loopback_endpoint(llama_url, "/health"), frozenset({"chat", "embeddings"})),
        RuntimeEndpoint("ollama", _loopback_endpoint(ollama_url, "/api/tags"), frozenset({"model_inventory", "embeddings"})),
    ], timeout_seconds=timeout_seconds)
    service_by_name = {item["name"]: item for item in services["services"]}

    llama_inventory = probe_loopback(_loopback_endpoint(llama_url, "/v1/models"), timeout_seconds)
    ollama_inventory = service_by_name["ollama"]
    model_ids: list[str] = []
    if llama_inventory.get("available") and isinstance(llama_inventory.get("data"), dict):
        data = llama_inventory["data"].get("data", [])
        if isinstance(data, list):
            model_ids.extend(
                "llama_cpp/" + item["id"] for item in data
                if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"].strip()
            )
    if ollama_inventory.get("available") and isinstance(ollama_inventory.get("data"), dict):
        models = ollama_inventory["data"].get("models", [])
        if isinstance(models, list):
            model_ids.extend(
                "ollama/" + (item.get("name") or item.get("model"))
                for item in models
                if isinstance(item, dict) and isinstance(item.get("name") or item.get("model"), str)
            )

    receipt: dict[str, Any] = {
        "schema": "heavenzfire.capacity-snapshot.v1",
        "host": {
            "platform": platform.platform(),
            "architecture": platform.machine(),
            "logical_cpu_count": os.cpu_count(),
            "memory": _memory_snapshot(),
            "database_filesystem": disk_result,
        },
        "services": services,
        "model_inventory": {
            "status": "measured" if llama_inventory.get("available") or ollama_inventory.get("available") else "unavailable",
            "model_ids": sorted(set(model_ids)),
            "llama_cpp_inventory_available": bool(llama_inventory.get("available")),
        },
        "egress_policy": "loopback_only",
        "unknowns": [
            "GPU memory and utilization are not measured by this portable probe.",
            "Service health does not prove successful model inference or workload throughput.",
            "RAM is unknown when optional psutil is not installed.",
        ],
    }
    canonical = json.dumps(receipt, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    receipt["receipt_sha256"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return receipt
