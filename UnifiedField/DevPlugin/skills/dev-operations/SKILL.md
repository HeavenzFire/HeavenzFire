---
name: dev-operations
description: Use when operating or verifying the HeavenzFire local developer stack, Dots swarm admission, Qwen inference, or worker receipts.
---

# HeavenzFire Dev operations

Use the HeavenzFire Dev MCP tools as the source of truth for local measurements.

- Start with `hf_dev_launcher_status`; report each service independently and keep reboot survival `NOT_VERIFIED` unless a real persisted startup proof is returned.
- Before any local model inference, call `hf_dev_ram_gate`. It requires measured free RAM, process RSS, and the exact installed Ollama model. Never download/pull a model or unload/terminate another process to make room. Blender and Talk are protected and must never be killed.
- `hf_dev_brain_infer` performs a real Ollama chat request only after the RAM and model-presence gates pass. It records success and fail-closed attempts separately. A requested model name is not evidence of inference; require the returned `inference: 1` receipt.
- Use `hf_dev_receipts` to report logical, concurrent, inference, and fail-closed counts with run, shard, worker, and error fields. Do not turn logical plans into concurrency or inference claims.
- `hf_dev_swarm_launch` is deliberately fail-closed until a real dispatch adapter, exact source commit, job-scoped `GITHUB_TOKEN` identity, and dispatch approval are available. It does not read or return token values, create secrets, or dispatch a workflow itself.
- All service probes and inference requests are loopback-only. No telemetry, hosted fallback, spend, external send, deletion, or merge is performed.
