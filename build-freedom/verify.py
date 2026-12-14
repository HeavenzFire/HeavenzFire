#!/usr/bin/env python3
"""Offline policy verifier and privacy-minimal evidence recorder.

This checks repository-owned profile/config invariants only. It does not visit
websites, inspect browser traffic, install extensions, or prove live blocking.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import platform
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROFILE_FILE = ROOT / "profiles.json"


def load_profiles():
    return json.loads(PROFILE_FILE.read_text(encoding="utf-8"))


def check_profiles(data):
    errors = []
    profiles = data.get("profiles", {})
    required = {"chatgpt.com", "muse.ai", "skiv.com", "owned_origin_template"}
    missing = sorted(required - profiles.keys())
    if missing:
        errors.append(f"missing profiles: {', '.join(missing)}")
    for domain in ("chatgpt.com", "muse.ai", "skiv.com"):
        p = profiles.get(domain, {})
        if p.get("origin_class") != "third_party":
            errors.append(f"{domain}: must be classified third_party")
        if p.get("service_worker_allowed") is not False:
            errors.append(f"{domain}: third-party service worker must be prohibited")
        if p.get("userscript", {}).get("unknown_requests") != "allow_and_record_locally":
            errors.append(f"{domain}: unknown requests must fail open")
        if p.get("userscript", {}).get("telemetry_interception") != "targeted_only":
            errors.append(f"{domain}: telemetry interception must be targeted")
    muse = profiles.get("muse.ai", {})
    preserve = set(muse.get("userscript", {}).get("preserve", []))
    expected = {"authentication", "agent_conversations", "connected_service_authorization", "browser_interactions", "background_task_status", "library_and_created_content", "application_state"}
    if not expected.issubset(preserve):
        errors.append("muse.ai: missing current agent workflow preservation controls")
    if any("video" in x for x in muse.get("functional_checks", [])):
        errors.append("muse.ai: legacy video-hosting checks must not be assigned to Meta Muse profile")
    if "video_player_initialization" not in profiles.get("skiv.com", {}).get("userscript", {}).get("preserve", []):
        errors.append("skiv.com: legacy video hosting checks belong in separate Skiv profile")
    owned = profiles.get("owned_origin_template", {})
    if owned.get("service_worker_allowed") is not True:
        errors.append("owned origin: service worker template must be enabled only for verified owned origins")
    policy = data.get("global_policy", {})
    if policy.get("third_party_service_worker_registration") != "prohibited":
        errors.append("global policy must prohibit third-party service-worker registration")
    if policy.get("telemetry_claim_scope") != "only_observed_and_verified_targets":
        errors.append("telemetry claims must be limited to observed and verified targets")
    if policy.get("no_credentials_or_request_bodies_in_evidence") is not True:
        errors.append("evidence policy must exclude credentials and request bodies")
    if policy.get("no_external_network_calls_from_verifier") is not True:
        errors.append("verifier must remain offline")
    return errors


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git_value(args):
    try:
        return subprocess.run(["git", *args], cwd=ROOT.parent, check=True, capture_output=True, text=True).stdout.strip()
    except Exception:
        return None


def build_evidence(errors, unit_tests=None):
    return {
        "schema_version": 1,
        "recorded_at_utc": datetime.now(timezone.utc).isoformat(),
        "suite": "HeavenzFire build-freedom offline policy verification",
        "suite_version": "1.0.0",
        "result": "PASS" if not errors else "FAIL",
        "profile_policy_validation": "PASS" if not errors else "FAIL",
        "checks_failed": len(errors),
        "unit_tests": unit_tests or {"command": "python -m unittest -v", "result": "NOT_RUN"},
        "errors": errors,
        "runtime": {"python": sys.version.split()[0], "platform": platform.platform()},
        "source": {"profiles_sha256": sha256(PROFILE_FILE), "git_commit": git_value(["rev-parse", "HEAD"]), "git_branch": git_value(["branch", "--show-current"])},
        "live_verification": {
            "browser_network_capture": "NOT_RUN",
            "chatgpt_live_functionality": "NOT_RUN",
            "meta_muse_live_functionality": "NOT_RUN",
            "skiv_live_functionality": "NOT_RUN",
            "extension_installation_or_deployment": "NOT_RUN",
            "telemetry_blocking_launch": "NOT_ESTABLISHED"
        },
        "privacy": {"request_urls": "not_collected", "request_bodies": "not_collected", "cookies_or_tokens": "not_collected", "user_identifiers": "not_collected"}
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-evidence", type=Path, help="write JSON evidence report to this path")
    args = parser.parse_args()
    try:
        errors = check_profiles(load_profiles())
    except Exception as exc:
        errors = [f"profile load/validation error: {type(exc).__name__}: {exc}"]
    test_run = subprocess.run([sys.executable, "-m", "unittest", "-v"], cwd=ROOT, capture_output=True, text=True)
    test_output = test_run.stdout + test_run.stderr
    test_count = None
    for line in test_output.splitlines():
        if line.startswith("Ran ") and " tests" in line:
            try:
                test_count = int(line.split()[1])
            except (ValueError, IndexError):
                pass
    unit_tests = {"command": "python -m unittest -v", "result": "PASS" if test_run.returncode == 0 else "FAIL", "tests_run": test_count, "exit_code": test_run.returncode, "output": test_output.strip()}
    if test_run.returncode != 0:
        errors.append("unit test suite failed")
    report = build_evidence(errors, unit_tests)
    print(json.dumps(report, indent=2))
    if args.write_evidence:
        args.write_evidence.parent.mkdir(parents=True, exist_ok=True)
        args.write_evidence.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 1 if errors or test_run.returncode else 0

if __name__ == "__main__":
    raise SystemExit(main())
