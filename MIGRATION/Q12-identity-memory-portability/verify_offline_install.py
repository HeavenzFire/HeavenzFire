"""Verify that Q12's pinned crypto dependency installs from a local wheelhouse only."""
import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

PIN = "cryptography==46.0.4"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--wheelhouse", required=True)
    args = parser.parse_args()
    wheelhouse = Path(args.wheelhouse)
    wheels = sorted(wheelhouse.glob("cryptography-46.0.4-*.whl"))
    if not wheels:
        raise SystemExit("BLOCKED: no cryptography==46.0.4 wheel found in local wheelhouse; no network fallback attempted")
    with tempfile.TemporaryDirectory(prefix="q12-offline-install-") as target:
        cmd = [
            sys.executable, "-m", "pip", "install", "--no-index",
            "--find-links", str(wheelhouse), "--only-binary=:all:",
            "--target", target, PIN
        ]
        result = subprocess.run(cmd, text=True, capture_output=True)
        if result.returncode:
            print(result.stdout)
            print(result.stderr, file=sys.stderr)
            raise SystemExit("FAIL: isolated offline pip installation failed")
        check = [
            sys.executable, "-I", "-c",
            "import sys; sys.path.insert(0, sys.argv[1]); import cryptography; "
            "assert cryptography.__version__ == '46.0.4'; print(cryptography.__version__)",
            target
        ]
        imported = subprocess.run(check, text=True, capture_output=True)
        if imported.returncode:
            print(imported.stderr, file=sys.stderr)
            raise SystemExit("FAIL: isolated dependency import/version check failed")
        print(json.dumps({
            "status": "PASS",
            "network": "disabled (--no-index)",
            "version": imported.stdout.strip(),
            "wheel": wheels[0].name,
            "wheel_sha256": hashlib.sha256(wheels[0].read_bytes()).hexdigest()
        }))


if __name__ == "__main__":
    main()
