#!/usr/bin/env python3
"""Local-only migration acceptance probe for HeavenzFire.

This harness never contacts Muse, Meta, or any vendor service. It probes only
explicit loopback URLs supplied by the operator. It does not read credentials,
start processes, modify configuration, or transmit telemetry.
"""
from __future__ import annotations

import argparse
import json
import socket
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse


@dataclass
class Check:
    name: str
    passed: bool
    detail: str
    elapsed_ms: float = 0.0


def local_url(value: str) -> bool:
    parsed = urlparse(value)
    return parsed.scheme in {"http", "https"} and parsed.hostname in {
        "127.0.0.1", "localhost", "::1"
    }


def get_json(url: str, timeout: float) -> tuple[int, Any]:
    if not local_url(url):
        raise ValueError("Only explicit loopback URLs are permitted")
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        raw = response.read(1_000_000)
        try:
            return response.status, json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return response.status, {"_body_preview": raw[:160].decode("utf-8", "replace")}


def probe(name: str, url: str, timeout: float) -> Check:
    start = time.perf_counter()
    try:
        status, payload = get_json(url, timeout)
        healthy = 200 <= status < 300
        return Check(name, healthy, f"HTTP {status}; response_type={type(payload).__name__}",
                     (time.perf_counter() - start) * 1000)
    except Exception as exc:
        return Check(name, False, f"{type(exc).__name__}: {exc}",
                     (time.perf_counter() - start) * 1000)


def run(args: argparse.Namespace) -> dict[str, Any]:
    checks: list[Check] = []
    if args.offline:
        # Offline acceptance is intentionally strict: all endpoints must be loopback.
        for name, url in (("unifiedfield", args.unifiedfield),
                          ("orchestrator", args.orchestrator),
                          ("peerlink", args.peerlink),
                          ("inference", args.inference)) + ((("llamacpp", args.llamacpp),) if args.llamacpp else ()):
            checks.append(probe(f"offline_{name}", url, args.timeout))
        checks.append(Check("no_vendor_credentials_required",
                            not args.vendor_auth_configured,
                            "Operator attestation flag; harness does not inspect secrets"))
        checks.append(Check("loopback_only_scope",
                            all(local_url(u) for u in
                                (args.unifiedfield, args.orchestrator, args.peerlink, args.inference) + ((args.llamacpp,) if args.llamacpp else ())),
                            "All configured service URLs must resolve to loopback"))
    else:
        for name, url in (("unifiedfield", args.unifiedfield),
                          ("orchestrator", args.orchestrator),
                          ("peerlink", args.peerlink),
                          ("inference", args.inference)) + ((("llamacpp", args.llamacpp),) if args.llamacpp else ()):
            checks.append(probe(f"online_{name}", url, args.timeout))
        checks.append(Check("vendor_independence_attestation",
                            not args.vendor_auth_configured,
                            "Operator attestation flag; hosted-provider credentials are not tested"))

    # Bounded concurrency test measures availability under the requested local load.
    if args.workers > 0:
        start = time.perf_counter()
        results: list[Check] = []
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = [pool.submit(probe, f"worker_probe_{i+1}", args.inference, args.timeout)
                       for i in range(args.workers)]
            for future in as_completed(futures):
                results.append(future.result())
        elapsed = (time.perf_counter() - start) * 1000
        passed = sum(c.passed for c in results)
        checks.append(Check("bounded_worker_saturation",
                            passed == args.workers,
                            f"{passed}/{args.workers} local inference probes succeeded; "
                            f"wall_ms={elapsed:.1f}; this is a probe count, not a throughput claim",
                            elapsed))
    return {
        "schema": "heavenzfire.q6.migration-report.v1",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "mode": "offline" if args.offline else "online",
        "scope": "loopback-only",
        "workers": args.workers,
        "checks": [asdict(c) for c in checks],
        "passed": sum(c.passed for c in checks),
        "failed": sum(not c.passed for c in checks),
        "acceptance": "PASS" if all(c.passed for c in checks) else "FAIL",
        "limitations": [
            "A successful health response does not prove model quality or sustained throughput.",
            "Online mode tests local services while the machine may have internet access; it does not test external endpoints.",
            "No process, firewall, DNS, credential store, or egress configuration is modified or inspected."
        ]
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true",
                        help="Run loopback-only offline acceptance checks")
    parser.add_argument("--unifiedfield", default="http://127.0.0.1:8765/health")
    parser.add_argument("--llamacpp", default=None,
                        help="Optional confirmed loopback llama.cpp health/completion endpoint")
    parser.add_argument("--orchestrator", default="http://127.0.0.1:18797/health")
    parser.add_argument("--peerlink", default="http://127.0.0.1:18990/health")
    parser.add_argument("--inference", default="http://127.0.0.1:11434/api/tags")
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--timeout", type=float, default=5.0)
    parser.add_argument("--vendor-auth-configured", action="store_true",
                        help="Explicitly attest that hosted-provider auth is configured; "
                             "the harness never reads credentials")
    parser.add_argument("--output", default="q6-migration-report.json")
    args = parser.parse_args()
    if args.workers < 0 or args.workers > 64 or args.timeout <= 0:
        parser.error("--workers must be 0..64 and --timeout must be positive")
    report = run(args)
    encoded = json.dumps(report, indent=2)
    with open(args.output, "w", encoding="utf-8") as handle:
        handle.write(encoded + "\n")
    print(encoded)
    return 0 if report["acceptance"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
