#!/usr/bin/env python3
"""Quota-capped, evidence-first coordinator for the HeavenzFire five-workstream wave.

This coordinates task slots; it does not spawn remote agents or execute work itself.
Python 3.10+, standard library only.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

SCHEMA = "heavenzfire.scale-coordinator.v1"
MAX_CONCURRENCY = 5
QUOTA_START = 16.0
QUOTA_CEILING_EXCLUSIVE = 20.0
PER_SLOT_QUOTA_BUDGET_PP = 0.5

INITIAL_TASKS = [
    {
        "id": "A-missing-children-hashes",
        "instance": "A",
        "workstream": "Missing-children source hashes (#383)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "research/missing-children-evidence-ledger-20261216",
        "head_sha": "8571a2894fbedd334f82f1b44b4a3ff60185dd09",
        "status": "queued",
        "counts": {"ci_success": 5, "ci_fail": 0, "ci_cancelled": 0, "ci_pending": 0,
                   "raw_sources_hashed": 0, "raw_sources_missing_or_unhashed": "unknown"},
        "next_step": "Inventory every source; acquire original bytes; compute SHA-256; reconcile expected, hashed, and missing.",
        "blocker": "Official ACF CSV bytes were not acquired; do not substitute metadata fingerprints.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "B-pediatric-launch-blockers",
        "instance": "B",
        "workstream": "Pediatric launch blockers (#375)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "pediatric/signed-verification-dual-approval-20261216",
        "head_sha": "bc4a913acae16b98b16fd406494b78c52ca18cb8",
        "status": "queued",
        "counts": {"ci_success": 1, "ci_fail": 0, "ci_cancelled": 1, "ci_pending": 0,
                   "reference_tests_pass": 29, "reference_tests_fail": 0},
        "next_step": "Rank safety, compliance, clinical, product, and operations blockers; assign owner-type and one clearing step.",
        "blocker": "Launch readiness and clinical/regulatory clearance are unverified.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "D-sophia-broad-ci-renderer",
        "instance": "D",
        "workstream": "Sophia broad CI + renderer (#360)",
        "repo": "HeavenzFire/EntangledMultimodalSystem-3",
        "branch": "sophia/body-rigging-20261216",
        "head_sha": "133f03e56c665f34cb5bda1aaa5f545381ecd4aa",
        "status": "queued",
        "counts": {"ci_success": 0, "ci_fail": 0, "ci_cancelled": 0, "ci_pending": 13},
        "next_step": "Collect completed runs at this exact head; cluster failures; report renderer status separately.",
        "blocker": "Current-head workflow verdict and renderer integration are unverified.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-oasis",
        "instance": "E",
        "workstream": "OASIS (#378)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "oasis/image-studio-generation-20261216",
        "head_sha": "08e646615e722d57954c3ad4fd3bca7f3a69f981",
        "status": "queued",
        "counts": {"ci_success": 4, "ci_fail": 0, "ci_cancelled": 1, "ci_pending": 0, "tests_pass": 23},
        "next_step": "Specify live-provider acceptance criteria while retaining fake-provider tests as test doubles.",
        "blocker": "No live generation provider verified.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-ears",
        "instance": "E",
        "workstream": "EARS (#374)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "lab/ears-real-clip-eval-20261216",
        "head_sha": "01be61fa5eaeec11f8c0029e0b548bd3cd9fc83b",
        "status": "queued",
        "counts": {"ci_success": 4, "ci_fail": 0, "ci_cancelled": 1, "ci_pending": 0,
                   "tests_pass": 12, "real_clips_evaluated": 0},
        "next_step": "Define rights-cleared clip manifest and repeatable scoring protocol.",
        "blocker": "No rights-cleared real clips; accuracy baseline unavailable.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-gatekeeper",
        "instance": "E",
        "workstream": "Gatekeeper (#373)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "feat/integrity-gatekeeper-v1.3.0",
        "head_sha": "4a0bd06a96c4a63db7feab82f28dda83c2518884",
        "status": "queued",
        "counts": {"ci_success": 4, "ci_fail": 0, "ci_cancelled": 1, "ci_pending": 0,
                   "harness_checks_pass": 28},
        "next_step": "Design independent egress-observation tests and evidence capture.",
        "blocker": "Harness checks do not prove zero network egress.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-meta",
        "instance": "E",
        "workstream": "Meta capture (#382)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "evidence/facebook-tr-har-capture-20261216",
        "head_sha": "a29c2b2d4ae28acf3a80e75441f76bf7967072bd",
        "status": "queued",
        "counts": {"ci_success": 5, "ci_fail": 0, "ci_cancelled": 0, "ci_pending": 0,
                   "redaction_tests_pass": 3},
        "next_step": "Specify real-browser HAR/CDP/NetLog/packet capture and redaction validation.",
        "blocker": "No real browser capture verified.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-revenue",
        "instance": "E",
        "workstream": "Revenue analysis (#380)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "business/revenue-verification-20261216",
        "head_sha": "d5305947d508c6e4fd945c29cc101acedf680885",
        "status": "queued",
        "counts": {"ci_success": 5, "ci_fail": 0, "ci_cancelled": 0, "ci_pending": 0,
                   "priced_services": 0, "sent_offers": 0, "paid_services": 0},
        "next_step": "Build an analysis-only cost/pricing model with explicit assumptions and sensitivity ranges.",
        "blocker": "No validated price, service delivery, or revenue evidence; no contact/payment actions allowed.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
    {
        "id": "E-lab",
        "instance": "E",
        "workstream": "Gyroid robustness Lab (#381)",
        "repo": "HeavenzFire/HeavenzFire",
        "branch": "lab/gyroid-q1-robustness-20261216",
        "head_sha": "b0c8663b0a92c17440e3c39ee3c2a5e932f244b7",
        "status": "queued",
        "counts": {"ci_success": 4, "ci_fail": 0, "ci_cancelled": 1, "ci_pending": 0,
                   "baseline_tests_pass": 6},
        "next_step": "Freeze Q1 mesh/state parameters and define repeatable robustness measurements.",
        "blocker": "No frozen Q1 mesh/state study or mesh-generator evidence.",
        "quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
    },
]

def initial_state() -> dict[str, Any]:
    return {
        "schema": SCHEMA,
        "policy": {
            "max_concurrency": MAX_CONCURRENCY,
            "quota_start_pct": QUOTA_START,
            "quota_used_pct": QUOTA_START,
            "quota_ceiling_exclusive_pct": QUOTA_CEILING_EXCLUSIVE,
            "per_slot_quota_budget_pp": PER_SLOT_QUOTA_BUDGET_PP,
            "stop_before_ceiling": True,
        },
        "slots": {},
        "quota_by_task_pp": {},
        "tasks": [dict(task) for task in INITIAL_TASKS],
        "evidence_schema": [
            "repo", "branch", "head_sha", "counts", "status", "blocker",
            "evidence_refs", "updated_at_utc",
        ],
        "rules": {
            "branch_only": True, "merge": False, "main_write": False,
            "spend": False, "payment": False, "contact": False,
            "credentials": False, "public_post": False, "deployment": False,
            "dedupe_key": ["repo", "branch", "head_sha", "workstream"],
            "same_branch_different_head": "conflict; quarantine both until reconciled",
            "refill": "after done or blocked, release slot then dispatch next queued task",
            "stop_conditions": ["evidence_complete", "proven_hard_blocker", "quota_checkpoint"],
        },
    }

def load_state(path: Path) -> dict[str, Any]:
    if not path.exists():
        return initial_state()
    state = json.loads(path.read_text(encoding="utf-8"))
    if state.get("schema") != SCHEMA:
        raise ValueError("Unsupported coordinator state schema")
    validate_state(state)
    return state

def validate_state(state: dict[str, Any]) -> None:
    seen: set[tuple[str, str, str, str]] = set()
    branch_heads: dict[tuple[str, str], str] = {}
    for task in state["tasks"]:
        key = (task["repo"], task["branch"], task["head_sha"], task["workstream"])
        if key in seen:
            raise ValueError(f"Duplicate task key: {key}")
        seen.add(key)
        branch_key = (task["repo"], task["branch"])
        old_head = branch_heads.setdefault(branch_key, task["head_sha"])
        if old_head != task["head_sha"]:
            raise ValueError(f"Branch-head conflict: {branch_key}")
    if len(state["slots"]) > MAX_CONCURRENCY:
        raise ValueError("Concurrency ceiling exceeded")
    used = float(state["policy"]["quota_used_pct"])
    if used >= QUOTA_CEILING_EXCLUSIVE:
        raise ValueError("Quota ceiling reached; coordinator must stop")

def save_state(path: Path, state: dict[str, Any]) -> None:
    validate_state(state)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temp.replace(path)

def dispatch(state: dict[str, Any]) -> list[dict[str, Any]]:
    validate_state(state)
    free = MAX_CONCURRENCY - len(state["slots"])
    assigned = []
    for task in state["tasks"]:
        if free <= 0:
            break
        if task["status"] != "queued":
            continue
        slot_number = 1
        while f"slot-{slot_number}" in state["slots"]:
            slot_number += 1
        slot_id = f"slot-{slot_number}"
        task["status"] = "running"
        task["slot_id"] = slot_id
        state["slots"][slot_id] = task["id"]
        assigned.append({"slot": slot_id, "task_id": task["id"], "instance": task["instance"]})
        free -= 1
    return assigned

def finish(state: dict[str, Any], task_id: str, outcome: str, evidence: dict[str, Any]) -> None:
    if outcome not in {"done", "blocked"}:
        raise ValueError("Outcome must be done or blocked")
    task = next((t for t in state["tasks"] if t["id"] == task_id), None)
    if task is None or task["status"] != "running":
        raise ValueError("Task is not currently running")
    required = {"repo", "branch", "head_sha", "counts", "status", "blocker", "evidence_refs", "updated_at_utc"}
    missing = required - evidence.keys()
    if missing:
        raise ValueError(f"Evidence missing fields: {sorted(missing)}")
    for key in ("repo", "branch", "head_sha"):
        if evidence[key] != task[key]:
            raise ValueError(f"Evidence {key} does not match registered task")
    if outcome == "done" and (not evidence["evidence_refs"] or not evidence["counts"]):
        raise ValueError("Done requires non-empty evidence references and counts")
    task.update(evidence)
    task["status"] = outcome
    slot_id = task.pop("slot_id")
    state["slots"].pop(slot_id, None)

def record_quota(state: dict[str, Any], delta_pp: float, slot_id: str) -> None:
    if not math.isfinite(delta_pp) or delta_pp < 0:
        raise ValueError("Quota delta must be a finite, non-negative number")
    if delta_pp > PER_SLOT_QUOTA_BUDGET_PP:
        raise ValueError("Per-slot quota checkpoint exceeded")
    task_id = state["slots"][slot_id] if slot_id in state["slots"] else None
    if task_id is None:
        raise ValueError("Quota must be attributed to an active slot")
    task_used = float(state["quota_by_task_pp"].get(task_id, 0.0))
    if task_used + delta_pp > PER_SLOT_QUOTA_BUDGET_PP:
        raise ValueError("Per-task quota checkpoint exceeded")
    new_total = float(state["policy"]["quota_used_pct"]) + delta_pp
    if new_total >= QUOTA_CEILING_EXCLUSIVE:
        raise ValueError("Would reach or exceed the hard quota ceiling; stop and queue work")
    state["quota_by_task_pp"][task_id] = round(task_used + delta_pp, 4)
    state["policy"]["quota_used_pct"] = round(new_total, 4)

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["init", "show", "dispatch", "finish", "quota"])
    parser.add_argument("--state", type=Path, default=Path(".scale-coordinator-state.json"))
    parser.add_argument("--task")
    parser.add_argument("--outcome", choices=["done", "blocked"])
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--slot")
    parser.add_argument("--delta-pp", type=float, default=0.0)
    args = parser.parse_args()
    state = load_state(args.state)
    if args.command == "init":
        save_state(args.state, state)
        print(f"initialized {args.state}")
    elif args.command == "show":
        print(json.dumps(state, indent=2, sort_keys=True))
    elif args.command == "dispatch":
        assigned = dispatch(state)
        save_state(args.state, state)
        print(json.dumps({"assigned": assigned, "active": len(state["slots"]),
                          "queued": sum(t["status"] == "queued" for t in state["tasks"])}, indent=2))
    elif args.command == "finish":
        if not args.task or not args.outcome or not args.evidence:
            parser.error("finish requires --task, --outcome, and --evidence")
        finish(state, args.task, args.outcome, json.loads(args.evidence.read_text(encoding="utf-8")))
        assigned = dispatch(state)
        save_state(args.state, state)
        print(json.dumps({"finished": args.task, "refilled": assigned,
                          "active": len(state["slots"])}, indent=2))
    elif args.command == "quota":
        if not args.slot:
            parser.error("quota requires --slot")
        record_quota(state, args.delta_pp, args.slot)
        save_state(args.state, state)
        print(json.dumps(state["policy"], indent=2))
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        print(f"coordinator error: {exc}", file=sys.stderr)
        raise SystemExit(2)
