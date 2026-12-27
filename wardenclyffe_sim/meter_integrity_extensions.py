"""Pure synthetic meter-integrity helpers; no hardware acquisition."""
import hashlib, json
from datetime import datetime
def _canon(x): return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode("utf-8")
def detect_sequence_anomalies(records):
    seen=set(); last={}; events=[]
    for index,row in enumerate(records):
        instrument=row.get("instrument_id"); seq=row.get("sequence")
        if not isinstance(instrument,str) or not instrument or not isinstance(seq,int) or seq<0:
            events.append({"index":index,"kind":"invalid_sequence_record"}); continue
        key=(instrument,seq)
        if key in seen: events.append({"index":index,"kind":"duplicate","instrument_id":instrument,"sequence":seq}); continue
        prior=last.get(instrument)
        if prior is not None:
            if seq<=prior: events.append({"index":index,"kind":"out_of_order","instrument_id":instrument,"sequence":seq})
            elif seq>prior+1: events.append({"index":index,"kind":"gap","instrument_id":instrument,"missing_from":prior+1,"missing_to":seq-1})
        seen.add(key); last[instrument]=seq
    return {"events":events,"valid":not events,"measured":False}
def validate_uncertainty_contract(row):
    try:
        v=float(row["voltage_v"]); i=float(row["current_a"]); sv=float(row["voltage_std_v"]); si=float(row["current_std_a"]); rho=float(row.get("correlation",0.0))
    except (KeyError,TypeError,ValueError): return {"valid":False,"reason":"missing_or_non_numeric_uncertainty","measured":False}
    if min(v,i,sv,si)<0 or not -1<=rho<=1: return {"valid":False,"reason":"uncertainty_out_of_bounds","measured":False}
    variance=(i*sv)**2+(v*si)**2+2*v*i*rho*sv*si
    if variance < -1e-12: return {"valid":False,"reason":"negative_propagated_variance","measured":False}
    return {"valid":True,"power_w":v*i,"power_std_w":variance**0.5,"measured":False}
def align_instrument_clocks(records, *, max_pair_skew_ms=5.0):
    groups={}
    for row in records:
        try:
            stamp=datetime.fromisoformat(row["utc"].replace("Z","+00:00"))
            if stamp.tzinfo is None: raise ValueError("timezone required")
            offset=float(row["offset_ms"]); uncertainty=float(row["uncertainty_ms"])
            if uncertainty<0: raise ValueError("negative uncertainty")
            groups.setdefault(row["sync_group"],[]).append((row["instrument_id"],stamp.timestamp()-offset/1000,uncertainty))
        except (KeyError,TypeError,ValueError,AttributeError) as exc: return {"valid":False,"reason":"invalid_clock_record","detail":str(exc),"measured":False}
    comparisons=[]
    for group,items in sorted(groups.items()):
        for n,a in enumerate(items):
            for b in items[n+1:]:
                skew=abs(a[1]-b[1])*1000; bound=a[2]+b[2]+max_pair_skew_ms
                comparisons.append({"sync_group":group,"instruments":[a[0],b[0]],"corrected_skew_ms":skew,"allowed_ms":bound,"within_bound":skew<=bound})
    return {"valid":all(x["within_bound"] for x in comparisons),"comparisons":comparisons,"measured":False}
def build_acquisition_ledger(records):
    previous="0"*64; entries=[]
    for index,row in enumerate(records):
        payload=_canon(row); digest=hashlib.sha256(bytes.fromhex(previous)+payload).hexdigest()
        entries.append({"index":index,"previous_sha256":previous,"record_sha256":hashlib.sha256(payload).hexdigest(),"entry_sha256":digest}); previous=digest
    return {"entries":entries,"head_sha256":previous,"measured":False}
def verify_acquisition_ledger(records,ledger):
    expected=build_acquisition_ledger(records); actual=ledger.get("entries",[])
    if len(actual)!=len(expected["entries"]): return {"valid":False,"reason":"ledger_length_mismatch","measured":False}
    valid=actual==expected["entries"] and ledger.get("head_sha256")==expected["head_sha256"]
    return {"valid":valid,"reason":None if valid else "ledger_chain_mismatch","head_sha256":expected["head_sha256"],"measured":False}
def enforce_measurement_nulls(evidence):
    return {"valid":evidence.get("physical_measurements") is None and evidence.get("measured") is False,"physical_measurements":None,"measured":False}
