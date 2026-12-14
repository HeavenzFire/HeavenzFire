#!/usr/bin/env python3
"""Offline-first Ollama model integrity checks and local smoke evaluations."""
from __future__ import annotations
import argparse, hashlib, json, os, platform, sys, time, urllib.error, urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
MANIFEST_PATH = ROOT / "models.json"
DEFAULT_API = "http://127.0.0.1:11434"
EVAL_CASES = [
    {"id": "arithmetic", "prompt": "Reply with only the number: 19 + 23 =", "must_contain": "42"},
    {"id": "instruction", "prompt": "Reply with exactly this word and nothing else: READY", "must_contain": "READY"},
]

def load_catalog(path: Path = MANIFEST_PATH) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1 or not isinstance(data.get("models"), list):
        raise ValueError("Unsupported or malformed model catalog")
    policy = data.get("policy", {})
    if policy.get("automatic_downloads") is not False or policy.get("remote_inference") is not False:
        raise ValueError("Catalog violates offline-only policy")
    return data

def ollama_root() -> Path:
    return Path(os.environ.get("OLLAMA_MODELS", str(Path.home() / ".ollama" / "models"))).expanduser()

def manifest_path(tag: str, root: Path | None = None) -> Path:
    name, sep, version = tag.partition(":")
    if not sep or not name or not version or "/" in name or ".." in name or "/" in version:
        raise ValueError(f"Unsafe or invalid Ollama tag: {tag!r}")
    return (root or ollama_root()) / "manifests" / "registry.ollama.ai" / "library" / name / version

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def verify_local_model(tag: str, api_models: dict[str, dict[str, Any]], root: Path | None = None) -> dict[str, Any]:
    root = root or ollama_root()
    path = manifest_path(tag, root)
    result = {"tag": tag, "manifest": str(path), "ok": False, "blobs_checked": 0, "errors": []}
    if not path.is_file():
        result["errors"].append("local Ollama manifest not found; model is not installed")
        return result
    try:
        raw = path.read_bytes()
        local_digest = hashlib.sha256(raw).hexdigest()
        api_entry = api_models.get(tag)
        if api_entry is None:
            result["errors"].append("model absent from local Ollama /api/tags response")
        else:
            api_digest = str(api_entry.get("digest", "")).removeprefix("sha256:")
            if api_digest != local_digest:
                result["errors"].append("Ollama API digest does not match local manifest bytes")
        manifest = json.loads(raw.decode("utf-8"))
        for descriptor in [manifest.get("config", {})] + manifest.get("layers", []):
            digest = str(descriptor.get("digest", ""))
            if not digest.startswith("sha256:") or len(digest) != 71:
                result["errors"].append(f"invalid blob digest descriptor: {digest!r}")
                continue
            hex_digest = digest.split(":", 1)[1]
            blob = root / "blobs" / ("sha256-" + hex_digest)
            if not blob.is_file():
                result["errors"].append(f"missing blob: {blob.name}")
            elif sha256_file(blob) != hex_digest:
                result["errors"].append(f"blob hash mismatch: {blob.name}")
            else:
                result["blobs_checked"] += 1
        result["local_manifest_sha256"] = local_digest
        result["ok"] = not result["errors"] and result["blobs_checked"] > 0
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        result["errors"].append(f"verification error: {type(exc).__name__}: {exc}")
    return result

def _loopback_url(api_base: str) -> str:
    from urllib.parse import urlparse
    parsed = urlparse(api_base)
    if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("Only plain HTTP loopback Ollama endpoints are permitted")
    return api_base.rstrip("/")

def local_api_tags(api_base: str = DEFAULT_API, timeout: float = 5.0) -> dict[str, dict[str, Any]]:
    request = urllib.request.Request(_loopback_url(api_base) + "/api/tags", headers={"Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    return {x.get("name"): x for x in payload.get("models", []) if x.get("name")}

def evaluate(model: str, api_base: str = DEFAULT_API, timeout: float = 60.0) -> dict[str, Any]:
    base = _loopback_url(api_base)
    outcomes = []
    for case in EVAL_CASES:
        payload = json.dumps({"model": model, "prompt": case["prompt"], "stream": False}).encode()
        request = urllib.request.Request(base + "/api/generate", data=payload, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = json.loads(response.read().decode("utf-8"))
            answer = str(body.get("response", ""))
            token_ok = case["must_contain"].casefold() in answer.casefold()
            outcomes.append({"case": case["id"], "passed": bool(answer.strip()) and token_ok,
                             "response_nonempty": bool(answer.strip()), "contains_expected_token": token_ok})
        except (OSError, urllib.error.URLError, json.JSONDecodeError) as exc:
            outcomes.append({"case": case["id"], "passed": False, "error": f"{type(exc).__name__}: {exc}"})
    return {"model": model, "passed": all(x["passed"] for x in outcomes), "cases": outcomes}

def write_evidence(kind: str, payload: dict[str, Any]) -> Path:
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    directory = ROOT / "evidence"
    directory.mkdir(parents=True, exist_ok=True)
    payload.update({"work_item": "Q11-offline-model-pack",
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "repository": os.environ.get("HF_REPOSITORY", "HeavenzFire/HeavenzFire"),
        "branch": os.environ.get("HF_BRANCH", "worker/q11-offline-model-pack-20261214"),
        "commit": os.environ.get("HF_COMMIT", "not-supplied"),
        "host": {"platform": platform.platform(), "python": sys.version.split()[0]},
        "network_policy": "loopback-only API; downloader not implemented"})
    path = directory / f"Q11_{stamp}_{kind}.json"
    path.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return path

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    vp = sub.add_parser("verify", help="verify installed Ollama manifests and blobs; never downloads")
    vp.add_argument("--model", action="append", dest="models")
    vp.add_argument("--write-evidence", action="store_true")
    ep = sub.add_parser("eval", help="run fixed smoke prompts through loopback Ollama only")
    ep.add_argument("--model", required=True)
    ep.add_argument("--write-evidence", action="store_true")
    args = parser.parse_args(argv)
    try:
        if args.command == "verify":
            catalog = load_catalog()
            selected = args.models or [x["ollama_tag"] for x in catalog["models"]]
            tags = local_api_tags()
            results = [verify_local_model(tag, tags) for tag in selected]
            payload = {"command": "verify", "passed": bool(results) and all(x["ok"] for x in results), "models": results}
            print(json.dumps(payload, indent=2))
            if args.write_evidence: print(f"evidence={write_evidence('verify', payload)}")
            return 0 if payload["passed"] else 1
        result = evaluate(args.model)
        payload = {"command": "eval", **result}
        print(json.dumps(payload, indent=2))
        if args.write_evidence: print(f"evidence={write_evidence('eval', payload)}")
        return 0 if result["passed"] else 1
    except (OSError, ValueError, urllib.error.URLError, json.JSONDecodeError) as exc:
        print(f"ERROR: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
