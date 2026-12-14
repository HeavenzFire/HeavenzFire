#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
command -v python3 >/dev/null 2>&1 || { echo "FAIL: python3 required" >&2; exit 1; }
python3 -m json.tool "$ROOT/config/host-boundary.json" >/dev/null
python3 -m unittest discover -s "$ROOT/tests" -v
if grep -R -n -E 'telemetry[[:space:]]*=[[:space:]]*enabled|analytics[[:space:]]*=[[:space:]]*true' "$ROOT"; then
  echo "FAIL: telemetry enablement marker found" >&2
  exit 1
fi
echo "PASS: static preflight checks"
