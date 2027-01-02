"""Explicit live smoke test for a configured remote SGLang Diffusion endpoint."""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

from capability_independence import remote_provider_from_environment


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generate", action="store_true", help="also generate and hash one image")
    parser.add_argument("--model", help="served model name; required with --generate")
    parser.add_argument("--prompt", help="image prompt; required with --generate")
    parser.add_argument("--output", default="diffusion-online-smoke.png", help="local output file")
    args = parser.parse_args()

    try:
        provider = remote_provider_from_environment()
    except Exception as exc:
        print(json.dumps({"state": "BLOCKED", "reason": type(exc).__name__, "detail": str(exc)}))
        return 2

    health = provider.health()
    print(json.dumps({"state": "HEALTHY" if health.get("available") else "UNAVAILABLE",
                      "provider": health.get("provider_id"),
                      "model_count": health.get("model_count", 0),
                      "error": health.get("error")}, sort_keys=True))
    if not health.get("available"):
        return 3
    if not args.generate:
        return 0
    if not args.model or not args.prompt:
        parser.error("--generate requires --model and --prompt")

    try:
        images = provider.generate_image(args.prompt, args.model, n=1)
        image = images[0]
        if not image.startswith(b"\x89PNG\r\n\x1a\n") and not image.startswith(b"\xff\xd8"):
            print(json.dumps({"state": "INVALID_OUTPUT", "reason": "unknown_image_signature"}))
            return 4
        output = Path(args.output)
        output.write_bytes(image)
        print(json.dumps({"state": "GENERATED", "provider": "sglang-diffusion",
                          "model": args.model, "bytes": len(image),
                          "sha256": hashlib.sha256(image).hexdigest(),
                          "output": str(output.resolve())}, sort_keys=True))
        return 0
    except Exception as exc:
        print(json.dumps({"state": "FAILED", "reason": type(exc).__name__, "detail": str(exc)}))
        return 5


if __name__ == "__main__":
    sys.exit(main())
