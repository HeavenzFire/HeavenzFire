#!/usr/bin/env python3
"""Offline structural/safety checks; not a complete uBlock grammar parser."""
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
FILTERS = ROOT / "filters" / "ublock-my-filters.txt"
HOSTS = ROOT / "hosts" / "telemetry-hosts.txt"
FIXTURES = ROOT / "tests" / "fixtures.json"

def main():
    ftext = FILTERS.read_text(encoding="utf-8")
    htext = HOSTS.read_text(encoding="utf-8")
    fx = json.loads(FIXTURES.read_text(encoding="utf-8"))
    errors = []
    active = [line.strip() for line in ftext.splitlines()
              if line.strip() and not line.lstrip().startswith("!")]

    for line in active:
        if not line.startswith("||"):
            errors.append(f"active filter lacks hostname anchor: {line}")
        if "$domain=chatgpt.com|muse.ai" not in line:
            errors.append(f"filter not scoped to both app origins: {line}")
        if "$important" in line:
            errors.append(f"$important forbidden: {line}")
        if any(token in line for token in ("||chatgpt.com^", "||muse.ai^", "||*/")):
            errors.append(f"broad application/path rule active: {line}")
        if not re.search(r"\\^[^$]*\\$domain=chatgpt\\.com\\|muse\\.ai$", line):
            errors.append(f"unexpected filter shape (manual uBO review still required): {line}")

    for marker in fx["required_safety_markers"]:
        if marker not in ftext:
            errors.append(f"missing safety marker: {marker}")
    for token in fx["forbidden_active_tokens"]:
        if any(token in line for line in active):
            errors.append(f"forbidden token active: {token}")

    host_entries = []
    for line in htext.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if len(parts) != 2 or parts[0] != "0.0.0.0":
            errors.append(f"malformed hosts entry: {line}")
        else:
            host_entries.append(parts[1])

    excluded = ("statsig.com", "statsigapi.net", "sentry.io", "ingest.sentry.io", "api.segment.io")
    if any(any(host == x or host.endswith("." + x) for x in excluded) for host in host_entries):
        errors.append("shared/operational service unexpectedly added to hosts blocklist")

    for item in fx["valid_filters"]:
        if not item.startswith("||") or "$domain=chatgpt.com|muse.ai" not in item:
            errors.append(f"fixture expected valid but malformed: {item}")
    for item in fx["invalid_filters"]:
        if item.startswith("||") and "$domain=chatgpt.com|muse.ai" in item and "*/" not in item and item not in ("||chatgpt.com^", "||muse.ai^"):
            errors.append(f"fixture expected invalid but appears scoped: {item}")

    if errors:
        for error in errors:
            print("ERROR:", error)
        print(f"RESULT: FAIL ({len(errors)} issue(s))")
        return 1
    print("RESULT: PASS")
    print(f"active uBlock filters: {len(active)}")
    print(f"hosts entries: {len(host_entries)}")
    print("checks: scope, anchors, broad-block prevention, important prevention, hosts syntax, exclusions")
    print("LIMIT: static checks only; not full uBlock parser or live-browser verification")
    return 0

if __name__ == "__main__":
    sys.exit(main())
