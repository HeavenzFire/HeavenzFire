#!/usr/bin/env python3
"""Evidence-aware W2-7 manifest and result validator. Python standard library only."""
from __future__ import annotations
import argparse, json, re, sys
from pathlib import Path
from datetime import datetime

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "tools/w2_7/manifest.json"
ALLOWED = {"PASS", "FAIL", "BLOCKED", "NOT_RUN", "INVALID", "WAIVED"}
REQUIRED = {"test_id", "draft_id", "artifact", "artifact_revision", "environment",
            "procedure", "expected", "observed", "status", "executed_at",
            "executor", "evidence"}

def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))

def validate_manifest(data):
    errors=[]
    if data.get("schema_version") != "1.0.0": errors.append("unsupported or missing schema_version")
    if not isinstance(data.get("drafts"), list) or not data["drafts"]: errors.append("drafts must be a non-empty array")
    ids=set()
    for draft in data.get("drafts", []):
        did=draft.get("id")
        if not did or did in ids: errors.append(f"missing or duplicate draft id: {did!r}")
        ids.add(did)
        if draft.get("status") not in {"BLOCKED","IMPLEMENTED_NOT_EXECUTED","SELF_TESTED_GPT_NOT_MUSE_VERIFIED","READY"}:
            errors.append(f"{did}: invalid inventory status")
        if not isinstance(draft.get("tests"), list) or not draft["tests"]:
            errors.append(f"{did}: tests must be a non-empty array")
    all_tests=[t for d in data.get("drafts",[]) for t in d.get("tests",[])]
    if len(all_tests) != len(set(all_tests)): errors.append("duplicate test IDs")
    if data.get("policy",{}).get("main_merge_prohibited") is not True: errors.append("main merge must remain prohibited")
    return errors

def validate_result(record, evidence_root: Path):
    errors=[]
    missing=REQUIRED-set(record)
    if missing: errors.append("missing fields: "+", ".join(sorted(missing)))
    if record.get("status") not in ALLOWED: errors.append("unsupported status")
    if record.get("status") == "PASS":
        for key in ("artifact_revision","environment","procedure","expected","observed","executed_at","executor"):
            if not record.get(key): errors.append(f"PASS missing execution field: {key}")
        if not isinstance(record.get("evidence"), list) or not record["evidence"]:
            errors.append("PASS requires at least one evidence file")
    if record.get("executed_at"):
        try: datetime.fromisoformat(record["executed_at"].replace("Z","+00:00"))
        except Exception: errors.append("executed_at must be ISO-8601")
    for raw in record.get("evidence",[]) if isinstance(record.get("evidence"),list) else []:
        p=Path(raw)
        if p.is_absolute() or ".." in p.parts: errors.append(f"unsafe evidence path: {raw}"); continue
        target=(evidence_root/p).resolve()
        try: target.relative_to(evidence_root.resolve())
        except ValueError: errors.append(f"evidence escapes root: {raw}"); continue
        if not target.is_file(): errors.append(f"evidence file does not exist: {raw}")
    return errors

def self_test():
    good={"test_id":"T1","draft_id":"D04","artifact":"tools/w2_7/verify.py",
          "artifact_revision":"abc123","environment":"Python 3","procedure":"self-test",
          "expected":"reject invalid PASS","observed":"rejected","status":"PASS",
          "executed_at":"2026-12-14T00:00:00Z","executor":"self-test","evidence":["proof.txt"]}
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp); (root/"proof.txt").write_text("observable evidence",encoding="utf-8")
        assert validate_result(good,root)==[], validate_result(good,root)
        bad=dict(good); bad["evidence"]=[]
        assert any("requires at least one evidence" in e for e in validate_result(bad,root))
        bad=dict(good); bad["evidence"]=["../escape.txt"]
        assert any("unsafe evidence path" in e for e in validate_result(bad,root))
        bad=dict(good); bad["executor"]=""
        assert any("PASS missing execution field: executor" in e for e in validate_result(bad,root))
        bad=dict(good); bad["status"]="MAYBE"
        assert any("unsupported status" in e for e in validate_result(bad,root))
    m=load_json(MANIFEST)
    assert validate_manifest(m)==[], validate_manifest(m)
    print("SELF-TEST PASS: valid evidence accepted; missing evidence, path traversal, missing executor, and unknown status rejected; manifest valid.")
    return 0

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--manifest",type=Path,default=MANIFEST)
    ap.add_argument("--evidence-root",type=Path,default=ROOT/"verification/evidence/W2-7")
    ap.add_argument("--results",type=Path,help="JSON array of result records")
    ap.add_argument("--self-test",action="store_true")
    args=ap.parse_args()
    if args.self_test: return self_test()
    try: data=load_json(args.manifest)
    except Exception as e: print(f"INVALID manifest: {e}",file=sys.stderr); return 2
    errors=validate_manifest(data)
    if errors:
        print("INVALID manifest:\n- "+"\n- ".join(errors),file=sys.stderr); return 2
    print("MANIFEST VALID")
    if args.results:
        try: records=load_json(args.results)
        except Exception as e: print(f"INVALID results: {e}",file=sys.stderr); return 2
        if not isinstance(records,list): print("INVALID results: expected JSON array",file=sys.stderr); return 2
        seen=set(); failed=False
        for rec in records:
            tid=rec.get("test_id")
            if tid in seen: print(f"INVALID duplicate result: {tid}",file=sys.stderr); failed=True
            seen.add(tid)
            problems=validate_result(rec,args.evidence_root)
            if problems: failed=True; print(f"{tid or '<missing-id>'}: INVALID: "+"; ".join(problems),file=sys.stderr)
            else: print(f"{tid}: {rec['status']}")
        return 2 if failed else 0
    print("No result records supplied; no draft tests have been executed.")
    return 0

if __name__ == "__main__": raise SystemExit(main())
