#!/usr/bin/env python3
"""Local-only importer/verifier for sanitized Guardian capture metadata."""
from __future__ import annotations
import argparse, hashlib, json, re, sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

ZERO = "0" * 64
SCHEMA = "hf.local-observation.v1"
SENSITIVE = re.compile(r"(^[^\s@]+@[^\s@]+\.[^\s@]+$|^\d{6,}$|^[a-f0-9]{16,}$|^[a-f0-9]{8}-[a-f0-9-]{27,}$|^(?:bearer\s+)?[A-Za-z0-9_-]{32,}\.?[A-Za-z0-9_-]*$)", re.I)
LONG_NUMERIC = re.compile(r"^\d{6,}$")
LONG_HEX = re.compile(r"^[a-f0-9]{16,}$", re.I)
UUID = re.compile(r"^[a-f0-9]{8}-[a-f0-9-]{27,}$", re.I)

def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def safe_label(value):
    if not isinstance(value, str): return "unlabeled"
    value = re.sub(r"[^A-Za-z0-9 _.-]", "_", value[:64])
    return "redacted-label" if SENSITIVE.match(value) else (value or "unlabeled")

def safe_host(value):
    if not isinstance(value, str): return ""
    try:
        parsed = urlsplit(value if "://" in value else "//" + value)
        host = parsed.hostname or ""
        if parsed.username or parsed.password or not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host): return ""
        return host.lower()
    except ValueError: return ""

def safe_path(value):
    if not isinstance(value, str) or not value.startswith("/"): return "/"
    parts = []
    for part in value.split("/"):
        if LONG_NUMERIC.match(part) or LONG_HEX.match(part) or UUID.match(part): parts.append(":redacted")
        elif re.fullmatch(r"[A-Za-z0-9_.:-]{0,80}", part): parts.append(part)
        else: parts.append(":redacted")
    return "/".join(parts)[:512] or "/"

def safe_category(value):
    return value[:64] if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.:-]+", value[:64]) else "unknown"

def normalize_snapshot(src):
    if not isinstance(src, dict) or src.get("schema") != "guardian-meta-ai-studio-capture.v1":
        raise ValueError("expected Guardian captureSnapshot JSON export")
    captured = src.get("capturedAt")
    if not isinstance(captured, str): captured = datetime.now(timezone.utc).isoformat()
    try: datetime.fromisoformat(captured.replace("Z", "+00:00"))
    except ValueError: raise ValueError("capturedAt is not a valid ISO timestamp")
    resources = src.get("resourceRequests") if isinstance(src.get("resourceRequests"), dict) else {}
    counts = resources.get("endpointInitiatorCounts") if isinstance(resources.get("endpointInitiatorCounts"), dict) else {}
    endpoints = []
    for compound, count in counts.items():
        if not isinstance(compound, str) or not isinstance(count, int) or isinstance(count, bool) or count < 0: continue
        parts = compound.split("|")
        if len(parts) != 2: continue
        parsed = urlsplit(parts[0])
        host, path = safe_host(parsed.netloc or parsed.scheme), safe_path(parsed.path)
        if host: endpoints.append({"host":host,"path":path,"resource_type":safe_category(parts[1]),"count":count})
    storage = src.get("storageKeyNames") if isinstance(src.get("storageKeyNames"), dict) else {}
    names = set()
    for area in ("localStorage","sessionStorage"):
        block = storage.get(area) if isinstance(storage.get(area), dict) else {}
        present = block.get("targetKeysPresent") if isinstance(block.get("targetKeysPresent"), dict) else {}
        names.update(k for k,v in present.items() if isinstance(k,str) and isinstance(v,bool) and v)
    fields = [{"field_name":n[:160],"broad_type":"unknown",
               "provenance":"target storage key-name presence; value not read"}
              for n in sorted(names) if not SENSITIVE.match(n)]
    privacy = src.get("privacySignals") if isinstance(src.get("privacySignals"), dict) else {}
    gpc = privacy.get("globalPrivacyControl")
    gpc_state = "on" if gpc is True else "off" if gpc is False else "unknown"
    return {
      "schema_version":SCHEMA,"observed_at":captured,"session_label":safe_label(src.get("label")),
      "surface":"meta-ai-studio","capture_method":"guardian-capture-snapshot","scope":"own_session",
      "evidence_status":"BROWSER_OBSERVED","endpoint_observations":sorted(endpoints,key=lambda x:(x["host"],x["path"],x["resource_type"])),
      "field_observations":fields,
      "consent_context":{"gpc_state":gpc_state,"notice_state":"unknown","consent_state":"unknown"},
      "limitations":[
       "Browser-visible metadata from one own-session capture only.",
       "No cookie/storage values, headers, request/response bodies, or URL query strings are imported.",
       "This helper summary does not preserve per-resource transfer sizes; size is unknown.",
       "Endpoint presence/count does not establish payload contents, server-side use, retention, sharing, or intent.",
       "A missing endpoint means not observed in this capture, not proof of absence."
      ]
    }

def entry_hash(sequence, previous_hash, record):
    return hashlib.sha256(canonical({"sequence":sequence,"previous_hash":previous_hash,"record":record})).hexdigest()

def read_chain(path):
    entries = []
    if path.exists():
        with path.open(encoding="utf-8") as stream:
            for line_no,line in enumerate(stream,1):
                if line.strip():
                    try: entries.append(json.loads(line))
                    except json.JSONDecodeError as exc: raise ValueError(f"invalid JSONL at line {line_no}") from exc
    previous = ZERO
    for expected,item in enumerate(entries,1):
        if item.get("sequence") != expected or item.get("previous_hash") != previous:
            raise ValueError(f"chain link mismatch at sequence {expected}")
        calculated = entry_hash(expected,previous,item.get("record"))
        if item.get("entry_hash") != calculated: raise ValueError(f"entry hash mismatch at sequence {expected}")
        previous = calculated
    return entries

def append_entry(path, record):
    path.parent.mkdir(parents=True,exist_ok=True)
    entries = read_chain(path)
    seq = len(entries)+1
    previous = entries[-1]["entry_hash"] if entries else ZERO
    digest = entry_hash(seq,previous,record)
    envelope = {"sequence":seq,"previous_hash":previous,"record":record,"entry_hash":digest}
    with path.open("a",encoding="utf-8",newline="\n") as stream:
        stream.write(json.dumps(envelope,sort_keys=True,ensure_ascii=False)+"\n")
    return envelope

def verify(path):
    entries = read_chain(path)
    return {"valid":True,"entry_count":len(entries),"head_hash":entries[-1]["entry_hash"] if entries else ZERO}

def diff_labels(path,before,after):
    selected = {}
    for item in read_chain(path):
        record = item["record"]
        if record.get("session_label") in (before,after): selected[record["session_label"]] = record
    if before not in selected or after not in selected: raise ValueError("both labels must exist in verified ledger")
    def mapping(record):
        return {(x["host"],x["path"],x["resource_type"]):x["count"] for x in record["endpoint_observations"]}
    a,b = mapping(selected[before]),mapping(selected[after])
    return [{"host":h,"path":p,"resource_type":t,"before_count":a.get((h,p,t),0),
             "after_count":b.get((h,p,t),0),"delta":b.get((h,p,t),0)-a.get((h,p,t),0)}
            for h,p,t in sorted(set(a)|set(b)) if a.get((h,p,t),0)!=b.get((h,p,t),0)]

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    imp=sub.add_parser("import"); imp.add_argument("--input",required=True,type=Path); imp.add_argument("--ledger",required=True,type=Path)
    ver=sub.add_parser("verify"); ver.add_argument("--ledger",required=True,type=Path)
    dif=sub.add_parser("diff"); dif.add_argument("--ledger",required=True,type=Path); dif.add_argument("--before",required=True); dif.add_argument("--after",required=True)
    args=parser.parse_args(argv)
    try:
        if args.command=="import":
            src=json.loads(args.input.read_text(encoding="utf-8"))
            out=append_entry(args.ledger,normalize_snapshot(src))
            print(json.dumps({"appended":True,"sequence":out["sequence"],"entry_hash":out["entry_hash"]},indent=2))
        elif args.command=="verify": print(json.dumps(verify(args.ledger),indent=2))
        else: print(json.dumps({"changes":diff_labels(args.ledger,safe_label(args.before),safe_label(args.after))},indent=2))
        return 0
    except (OSError,ValueError,json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}",file=sys.stderr); return 2

if __name__=="__main__": raise SystemExit(main())
