"""Pixel-grounded Ollama vision adapter. Never claims perception without vision capability."""
from __future__ import annotations
import base64
import json
import urllib.request

OLLAMA = "http://127.0.0.1:11434"

def _post(path: str, payload: dict, timeout: int = 12) -> dict:
    req = urllib.request.Request(OLLAMA + path, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.load(response)

def inspect_image(image_path: str, model: str, prompt: str = "Describe only visible details.") -> dict:
    if not model:
        return {"status": "abstain", "reason": "No vision model configured; no model will be downloaded."}
    try:
        info = _post("/api/show", {"name": model}, timeout=5)
        caps = set(info.get("capabilities") or [])
        if "vision" not in caps:
            return {"status": "abstain", "model": model,
                    "reason": "Installed model does not declare vision capability."}
        with open(image_path, "rb") as f:
            encoded = base64.b64encode(f.read()).decode("ascii")
        result = _post("/api/generate", {"model": model, "prompt": prompt,
                       "images": [encoded], "stream": False}, timeout=45)
        return {"status": "observed", "model": model,
                "description": str(result.get("response", "")).strip()}
    except Exception as exc:
        return {"status": "abstain", "model": model, "reason": type(exc).__name__ + ": " + str(exc)[:180]}

if __name__ == "__main__":
    print(json.dumps(inspect_image("", "", "Describe this frame."), indent=2))
