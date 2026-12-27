"""Synthetic-only meter recovery, calibration, clock and ledger policy helpers."""
import hashlib, json
from datetime import datetime

def _canon(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def classify_sequence_gap(expected_sequence, observed_sequence, *, max_reorder_window=3, checkpoint_sequence=None):
    if not all(isinstance(x,int) and x>=0 for x in (expected_sequence,observed_sequence,max_reorder_window)):
        return {"status":"invalid","recoverable":False,"reason":"invalid_sequence_or_window","measured":False}
    if observed_sequence < expected_sequence:
        return {"status":"duplicate_or_stale","recoverable":False,"reason":"below_expected","measured":False}
    if observed_sequence == expected_sequence:
        return {"status":"contiguous","recoverable":True,"missing":[],"checkpoint_sequence":checkpoint_sequence,"measured":False}
    missing=list(range(expected_sequence,observed_sequence))
    recoverable=len(missing)<=max_reorder_window
    if checkpoint_sequence is not None and observed_sequence<=checkpoint_sequence:
        recoverable=False
    return {"status":"recoverable_gap" if recoverable else "terminal_gap","recoverable":recoverable,
            "missing":missing,"checkpoint_sequence":checkpoint_sequence,
            "reason":None if recoverable else "gap_exceeds_window_or_checkpoint","measured":False}

def bind_uncertainty_to_certificate(record, certificate):
    required=("certificate_id","instrument_id","valid_from_utc","valid_to_utc","voltage_unit","current_unit","coverage_probability")
    if any(k not in certificate for k in required):
        return {"valid":False,"reason":"incomplete_certificate","measured":False}
    try:
        stamp=datetime.fromisoformat(record["utc"].replace("Z","+00:00"))
        start=datetime.fromisoformat(certificate["valid_from_utc"].replace("Z","+00:00"))
        end=datetime.fromisoformat(certificate["valid_to_utc"].replace("Z","+00:00"))
        probability=float(certificate["coverage_probability"])
        voltage=float(record["voltage_v"]); current=float(record["current_a"])
    except (KeyError,TypeError,ValueError,AttributeError):
        return {"valid":False,"reason":"invalid_binding_fields","measured":False}
    if stamp.tzinfo is None or start.tzinfo is None or end.tzinfo is None or not start<=stamp<=end:
        return {"valid":False,"reason":"outside_certificate_validity","measured":False}
    if record.get("instrument_id")!=certificate["instrument_id"] or record.get("certificate_id")!=certificate["certificate_id"]:
        return {"valid":False,"reason":"identity_mismatch","measured":False}
    if record.get("voltage_unit")!=certificate["voltage_unit"] or record.get("current_unit")!=certificate["current_unit"]:
        return {"valid":False,"reason":"unit_mismatch","measured":False}
    if not 0<probability<1 or min(voltage,current)<0:
        return {"valid":False,"reason":"coverage_or_reading_out_of_bounds","measured":False}
    return {"valid":True,"certificate_id":certificate["certificate_id"],"coverage_probability":probability,"measured":False}

def fit_clock_drift(sync_epochs, *, max_abs_drift_ppm=100.0, max_residual_ms=2.0):
    """Least-squares offset-vs-elapsed-time fit; no clock is adjusted."""
    if len(sync_epochs)<2:
        return {"valid":False,"reason":"insufficient_sync_epochs","measured":False}
    try:
        xs=[float(x["elapsed_s"]) for x in sync_epochs]
        ys=[float(x["offset_ms"]) for x in sync_epochs]
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_sync_epoch","measured":False}
    if any(not __import__("math").isfinite(x) for x in xs+ys) or len(set(xs))<2:
        return {"valid":False,"reason":"nonfinite_or_duplicate_epochs","measured":False}
    xm=sum(xs)/len(xs); ym=sum(ys)/len(ys)
    denom=sum((x-xm)**2 for x in xs)
    slope=sum((x-xm)*(y-ym) for x,y in zip(xs,ys))/denom
    intercept=ym-slope*xm
    residuals=[y-(intercept+slope*x) for x,y in zip(xs,ys)]
    max_res=max(abs(r) for r in residuals)
    drift_ppm=slope*1000.0
    valid=abs(drift_ppm)<=max_abs_drift_ppm and max_res<=max_residual_ms
    return {"valid":valid,"drift_ppm":drift_ppm,"intercept_ms":intercept,"max_residual_ms":max_res,
            "reason":None if valid else "drift_or_residual_limit_exceeded","measured":False}

def build_ledger_checkpoint(entries, *, checkpoint_id, key_id, previous_checkpoint_sha256=None):
    """Hash checkpoint metadata; key_id is an identifier, never key material or a signature."""
    if not checkpoint_id or not key_id:
        raise ValueError("checkpoint_id and key_id are required")
    body={"checkpoint_id":checkpoint_id,"key_id":key_id,"entry_count":len(entries),
          "ledger_head_sha256":entries[-1]["entry_sha256"] if entries else "0"*64,
          "previous_checkpoint_sha256":previous_checkpoint_sha256}
    digest=hashlib.sha256(_canon(body)).hexdigest()
    return {**body,"checkpoint_sha256":digest,"signed":False,"measured":False}

def verify_checkpoint_chain(checkpoints):
    previous=None
    for index,cp in enumerate(checkpoints):
        body={k:cp.get(k) for k in ("checkpoint_id","key_id","entry_count","ledger_head_sha256","previous_checkpoint_sha256")}
        digest=hashlib.sha256(_canon(body)).hexdigest()
        if cp.get("checkpoint_sha256")!=digest or cp.get("previous_checkpoint_sha256")!=previous:
            return {"valid":False,"index":index,"reason":"checkpoint_chain_mismatch","measured":False}
        if index and cp.get("key_id")==checkpoints[index-1].get("key_id") and cp.get("rotation_required",False):
            return {"valid":False,"index":index,"reason":"rotation_not_applied","measured":False}
        previous=digest
    return {"valid":True,"checkpoint_count":len(checkpoints),"measured":False}

def classify_sensor_range(value, *, lower, upper, saturation_low=None, saturation_high=None):
    """Flag clipping/overrange; never clamp or synthesize a replacement reading."""
    try: v=float(value); lo=float(lower); hi=float(upper)
    except (TypeError,ValueError): return {"status":"missing_or_invalid","accepted":False,"value":None,"measured":False}
    if lo>hi: return {"status":"invalid_range","accepted":False,"value":None,"measured":False}
    if saturation_low is not None and v<=float(saturation_low):
        return {"status":"low_saturation","accepted":False,"value":v,"measured":False}
    if saturation_high is not None and v>=float(saturation_high):
        return {"status":"high_saturation","accepted":False,"value":v,"measured":False}
    if v<lo or v>hi: return {"status":"out_of_range","accepted":False,"value":v,"measured":False}
    return {"status":"in_range","accepted":True,"value":v,"measured":False}

def compose_uncertainty_budget(components, correlation):
    """Combine standard-uncertainty terms using an explicit correlation matrix."""
    import math
    n=len(components)
    if n==0 or len(correlation)!=n or any(len(row)!=n for row in correlation):
        return {"valid":False,"reason":"dimension_mismatch","measured":False}
    try:
        u=[float(item["standard_uncertainty"]) for item in components]
        names=[str(item["name"]) for item in components]
        r=[[float(v) for v in row] for row in correlation]
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_component_or_correlation","measured":False}
    if any(not math.isfinite(v) or v<0 for v in u) or any(not math.isfinite(v) for row in r for v in row):
        return {"valid":False,"reason":"nonfinite_or_negative_uncertainty","measured":False}
    if any(abs(r[i][i]-1.0)>1e-10 for i in range(n)) or any(abs(r[i][j]-r[j][i])>1e-10 for i in range(n) for j in range(n)) or any(abs(r[i][j])>1.0+1e-10 for i in range(n) for j in range(n)):
        return {"valid":False,"reason":"invalid_correlation_matrix","measured":False}
    # Semidefinite LDL-style check tolerates zero pivots only when the residual column is zero.
    a=[row[:] for row in r]
    for k in range(n):
        pivot=a[k][k]
        if pivot < -1e-10: return {"valid":False,"reason":"correlation_not_positive_semidefinite","measured":False}
        if abs(pivot)<=1e-10:
            if any(abs(a[i][k])>1e-8 for i in range(k+1,n)):
                return {"valid":False,"reason":"correlation_not_positive_semidefinite","measured":False}
            continue
        for i in range(k+1,n):
            for j in range(k+1,n):
                a[i][j]-=a[i][k]*a[k][j]/pivot
    variance=sum(u[i]*u[j]*r[i][j] for i in range(n) for j in range(n))
    if variance < -1e-9: return {"valid":False,"reason":"negative_propagated_variance","measured":False}
    return {"valid":True,"standard_uncertainty":math.sqrt(max(0.0,variance)),"variance":max(0.0,variance),
            "components":names,"correlation_assumption":"caller_supplied_matrix","measured":False}

def resume_after_watermark(committed_watermark, replay_cursor, incoming_sequences):
    """Resume a synthetic acquisition stream without replaying committed records."""
    if not isinstance(committed_watermark,int) or committed_watermark<0 or not isinstance(replay_cursor,int) or replay_cursor<committed_watermark+1:
        return {"valid":False,"reason":"invalid_or_regressed_resume_cursor","accepted":[],"measured":False}
    if any(not isinstance(x,int) or x<0 for x in incoming_sequences):
        return {"valid":False,"reason":"invalid_sequence","accepted":[],"measured":False}
    fresh=[x for x in incoming_sequences if x>=replay_cursor]
    if any(fresh[i]<=fresh[i-1] for i in range(1,len(fresh))):
        return {"valid":False,"reason":"nonmonotonic_fresh_sequence","accepted":[],"measured":False}
    duplicates=[x for x in incoming_sequences if x<=committed_watermark or x<replay_cursor]
    gaps=[]
    for left,right in zip(fresh,fresh[1:]):
        if right>left+1: gaps.extend(range(left+1,right))
    next_watermark=max([committed_watermark]+fresh)
    return {"valid":True,"accepted":fresh,"suppressed_duplicates":duplicates,"missing_sequences":gaps,
            "next_watermark":next_watermark,"next_replay_cursor":next_watermark+1,"measured":False}

def compare_clock_fit_with_robust_policy(sync_epochs, *, outlier_mad_scale=3.5):
    """Compare OLS with deterministic Theil-Sen/median residual outlier diagnostics."""
    import math
    from itertools import combinations
    if len(sync_epochs)<3 or outlier_mad_scale<=0:
        return {"valid":False,"reason":"insufficient_epochs_or_invalid_threshold","measured":False}
    try:
        xs=[float(row["elapsed_s"]) for row in sync_epochs]
        ys=[float(row["offset_ms"]) for row in sync_epochs]
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_sync_epoch","measured":False}
    if any(not math.isfinite(v) for v in xs+ys) or len(set(xs))!=len(xs):
        return {"valid":False,"reason":"nonfinite_or_duplicate_epochs","measured":False}
    pairs=[(ys[j]-ys[i])/(xs[j]-xs[i]) for i,j in combinations(range(len(xs)),2)]
    slopes=sorted(pairs); n=len(slopes)
    robust_slope=(slopes[n//2] if n%2 else (slopes[n//2-1]+slopes[n//2])/2)
    intercepts=sorted(y-robust_slope*x for x,y in zip(xs,ys)); n=len(intercepts)
    robust_intercept=intercepts[n//2] if n%2 else (intercepts[n//2-1]+intercepts[n//2])/2
    residuals=[y-(robust_intercept+robust_slope*x) for x,y in zip(xs,ys)]
    center=sorted(residuals)[len(residuals)//2]
    deviations=sorted(abs(v-center) for v in residuals)
    mad=deviations[len(deviations)//2]
    threshold=outlier_mad_scale*1.4826*mad
    if threshold<1e-12: threshold=1e-9
    outliers=[i for i,value in enumerate(residuals) if abs(value-center)>threshold]
    xm=sum(xs)/len(xs); ym=sum(ys)/len(ys)
    ols_slope=sum((x-xm)*(y-ym) for x,y in zip(xs,ys))/sum((x-xm)**2 for x in xs)
    return {"valid":True,"ols_slope_ms_per_s":ols_slope,"robust_slope_ms_per_s":robust_slope,
            "robust_intercept_ms":robust_intercept,"residuals_ms":residuals,"median_absolute_deviation_ms":mad,
            "outlier_indices":outliers,"outlier_threshold_ms":threshold,"measured":False}

def _merkle_parent(left_hex, right_hex):
    import hashlib
    return hashlib.sha256(b"\x01"+bytes.fromhex(left_hex)+bytes.fromhex(right_hex)).hexdigest()

def build_retained_inclusion_proof(entry_hashes, index):
    """Build a deterministic binary Merkle proof for a retained synthetic ledger entry."""
    import hashlib
    if not entry_hashes or not isinstance(index,int) or index<0 or index>=len(entry_hashes):
        return {"valid":False,"reason":"invalid_leaf_index_or_empty_tree","measured":False}
    if any(not isinstance(x,str) or len(x)!=64 or any(c not in "0123456789abcdef" for c in x) for x in entry_hashes):
        return {"valid":False,"reason":"invalid_leaf_hash","measured":False}
    level=[hashlib.sha256(b"\x00"+bytes.fromhex(x)).hexdigest() for x in entry_hashes]
    position=index; proof=[]
    while len(level)>1:
        sibling=position^1
        if sibling>=len(level): sibling=position
        proof.append({"side":"left" if sibling<position else "right","hash":level[sibling]})
        level=[_merkle_parent(level[i],level[i+1] if i+1<len(level) else level[i]) for i in range(0,len(level),2)]
        position//=2
    return {"valid":True,"leaf_index":index,"leaf_count":len(entry_hashes),"leaf_hash":entry_hashes[index],
            "root_sha256":level[0],"proof":proof,"measured":False}

def verify_retained_inclusion_proof(proof):
    import hashlib
    if not proof.get("valid") or not isinstance(proof.get("leaf_hash"),str):
        return {"valid":False,"reason":"invalid_proof_envelope","external_trust_anchor":False,"measured":False}
    try:
        value=hashlib.sha256(b"\x00"+bytes.fromhex(proof["leaf_hash"])).hexdigest()
        for item in proof["proof"]:
            sibling=item["hash"]
            value=_merkle_parent(sibling,value) if item["side"]=="left" else _merkle_parent(value,sibling)
        ok=value==proof["root_sha256"]
    except (KeyError,TypeError,ValueError):
        ok=False
    return {"valid":ok,"reason":None if ok else "inclusion_path_mismatch","external_trust_anchor":False,"measured":False}

def describe_retention_gaps(pruned_through_sequence, retained_sequences):
    """Report pruned history separately from retained records; never infer missing data."""
    if not isinstance(pruned_through_sequence,int) or pruned_through_sequence<0 or any(not isinstance(x,int) or x<0 for x in retained_sequences):
        return {"valid":False,"reason":"invalid_retention_metadata","measured":False}
    if retained_sequences!=sorted(set(retained_sequences)):
        return {"valid":False,"reason":"retained_sequences_not_strictly_ordered","measured":False}
    gaps=[]
    if retained_sequences:
        start=pruned_through_sequence+1
        end=retained_sequences[0]-1
        if end>=start: gaps.append([start,end])
        for left,right in zip(retained_sequences,retained_sequences[1:]):
            if right>left+1: gaps.append([left+1,right-1])
    return {"valid":True,"pruned_through_sequence":pruned_through_sequence,"retained_sequences":retained_sequences,
            "explicit_gaps":gaps,"history_before_prune_available":False,"external_trust_anchor":False,"measured":False}

def validate_acquisition_evidence_envelope(envelope, raw_payload):
    """Bind synthetic raw bytes to UTC, sequence, instrument and unit provenance."""
    import hashlib, math
    from datetime import datetime
    required=("instrument_id","source_id","utc","sequence","units","raw_payload_sha256")
    if any(k not in envelope for k in required):
        return {"valid":False,"reason":"missing_provenance_field","measured":False}
    try:
        stamp=datetime.fromisoformat(str(envelope["utc"]).replace("Z","+00:00"))
        sequence=envelope["sequence"]
        units=envelope["units"]
        expected=str(envelope["raw_payload_sha256"])
    except (TypeError,ValueError):
        return {"valid":False,"reason":"invalid_provenance_field","measured":False}
    if stamp.tzinfo is None or not envelope["instrument_id"] or not envelope["source_id"] or not isinstance(sequence,int) or sequence<0:
        return {"valid":False,"reason":"invalid_identity_time_or_sequence","measured":False}
    if not isinstance(units,dict) or not units or any(not isinstance(k,str) or not isinstance(v,str) or not v for k,v in units.items()):
        return {"valid":False,"reason":"invalid_unit_map","measured":False}
    payload=raw_payload if isinstance(raw_payload,bytes) else str(raw_payload).encode("utf-8")
    actual=hashlib.sha256(payload).hexdigest()
    if expected!=actual:
        return {"valid":False,"reason":"raw_payload_hash_mismatch","measured":False}
    body={"instrument_id":envelope["instrument_id"],"source_id":envelope["source_id"],"utc":stamp.isoformat(),
          "sequence":sequence,"units":dict(sorted(units.items())),"raw_payload_sha256":actual}
    digest=hashlib.sha256(_canon(body)).hexdigest()
    return {"valid":True,"evidence_sha256":digest,"raw_payload_sha256":actual,"sequence":sequence,
            "instrument_id":envelope["instrument_id"],"source_id":envelope["source_id"],
            "physical_measurement":None,"measured":False}

def validate_certificate_status(certificate, sample_utc):
    """Validate UTC validity and revocation-effective boundaries, inclusive/exclusive by policy."""
    from datetime import datetime
    try:
        stamp=datetime.fromisoformat(str(sample_utc).replace("Z","+00:00"))
        start=datetime.fromisoformat(str(certificate["valid_from_utc"]).replace("Z","+00:00"))
        end=datetime.fromisoformat(str(certificate["valid_to_utc"]).replace("Z","+00:00"))
        revoked=certificate.get("revoked_at_utc")
        revoked_at=datetime.fromisoformat(str(revoked).replace("Z","+00:00")) if revoked else None
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_certificate_time_fields","measured":False}
    if any(x.tzinfo is None for x in (stamp,start,end)) or (revoked_at and revoked_at.tzinfo is None):
        return {"valid":False,"reason":"timezone_required","measured":False}
    if start>end: return {"valid":False,"reason":"invalid_validity_interval","measured":False}
    if stamp<start or stamp>end: return {"valid":False,"reason":"outside_certificate_validity","measured":False}
    if revoked_at and stamp>=revoked_at: return {"valid":False,"reason":"certificate_revoked","revoked_at_utc":revoked_at.isoformat(),"measured":False}
    return {"valid":True,"reason":None,"revoked":False,"measured":False}

def interpolate_calibration(points, query, *, certificate_start_utc=None, certificate_end_utc=None):
    """Linear interpolation only inside calibrated point range and optional certificate interval."""
    from datetime import datetime
    try:
        x=float(query)
        parsed=[(float(p["input"]),float(p["output"])) for p in points]
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_calibration_point","measured":False}
    import math
    if not math.isfinite(x) or len(parsed)<2 or any(not math.isfinite(a) or not math.isfinite(b) for a,b in parsed):
        return {"valid":False,"reason":"invalid_or_insufficient_calibration_points","measured":False}
    if any(parsed[i][0]>=parsed[i+1][0] for i in range(len(parsed)-1)):
        return {"valid":False,"reason":"calibration_inputs_not_strictly_increasing","measured":False}
    if x<parsed[0][0] or x>parsed[-1][0]:
        return {"valid":False,"reason":"extrapolation_forbidden","measured":False}
    for key,value in (("certificate_start",certificate_start_utc),("certificate_end",certificate_end_utc)):
        if value is not None:
            try: stamp=datetime.fromisoformat(str(value).replace("Z","+00:00"))
            except (TypeError,ValueError): return {"valid":False,"reason":"invalid_certificate_boundary","measured":False}
            if stamp.tzinfo is None: return {"valid":False,"reason":"timezone_required","measured":False}
            if key=="certificate_start": start=stamp
            else: end=stamp
    if certificate_start_utc is not None and certificate_end_utc is not None and start>end:
        return {"valid":False,"reason":"invalid_certificate_interval","measured":False}
    for i in range(len(parsed)-1):
        x0,y0=parsed[i]; x1,y1=parsed[i+1]
        if x0<=x<=x1:
            value=y0+(x-x0)*(y1-y0)/(x1-x0)
            return {"valid":True,"output":value,"segment":[i,i+1],"extrapolated":False,"measured":False}
    return {"valid":False,"reason":"calibration_segment_not_found","measured":False}

def assess_multichannel_coherence(samples, *, max_skew_ms):
    """Assess one acquisition epoch across channels; report skew without timestamp correction."""
    from datetime import datetime
    import math
    try: limit=float(max_skew_ms)
    except (TypeError,ValueError): return {"valid":False,"reason":"invalid_skew_limit","measured":False}
    if not math.isfinite(limit) or limit<0 or not samples:
        return {"valid":False,"reason":"invalid_skew_limit_or_empty_samples","measured":False}
    rows=[]
    for item in samples:
        try:
            stamp=datetime.fromisoformat(str(item["utc"]).replace("Z","+00:00"))
            channel=str(item["channel"])
        except (KeyError,TypeError,ValueError):
            return {"valid":False,"reason":"invalid_channel_timestamp","measured":False}
        if stamp.tzinfo is None or not channel:
            return {"valid":False,"reason":"timezone_or_channel_required","measured":False}
        rows.append((channel,stamp.timestamp()*1000.0))
    names=[x[0] for x in rows]
    if len(set(names))!=len(names):
        return {"valid":False,"reason":"duplicate_channel","measured":False}
    times=sorted(x[1] for x in rows)
    median=times[len(times)//2] if len(times)%2 else (times[len(times)//2-1]+times[len(times)//2])/2
    skew=max(times)-min(times)
    offsets={name:stamp-median for name,stamp in rows}
    return {"valid":skew<=limit,"coherent":skew<=limit,"max_skew_ms":skew,"channel_offsets_ms":offsets,
            "common_epoch_utc_ms":median,"reason":None if skew<=limit else "channel_skew_exceeded",
            "timestamps_corrected":False,"measured":False}

def convert_dimensionally(value, source_unit, target_unit, unit_definitions):
    """Convert using exact rational SI factors; unit registry is explicit caller input."""
    from fractions import Fraction
    import math
    try:
        source=unit_definitions[source_unit]; target=unit_definitions[target_unit]
        if source["dimension"]!=target["dimension"]:
            return {"valid":False,"reason":"incompatible_dimensions","measured":False}
        sf=Fraction(int(source["factor_num"]),int(source["factor_den"]))
        tf=Fraction(int(target["factor_num"]),int(target["factor_den"]))
        if sf<=0 or tf<=0: return {"valid":False,"reason":"invalid_unit_factor","measured":False}
        amount=Fraction(str(value))
    except KeyError:
        return {"valid":False,"reason":"unknown_unit","measured":False}
    except (TypeError,ValueError,ZeroDivisionError):
        return {"valid":False,"reason":"invalid_value_or_unit_factor","measured":False}
    if not math.isfinite(float(amount)):
        return {"valid":False,"reason":"nonfinite_value","measured":False}
    result=amount*sf/tf
    return {"valid":True,"value_numerator":result.numerator,"value_denominator":result.denominator,
            "value_float":float(result),"dimension":source["dimension"],"source_unit":source_unit,
            "target_unit":target_unit,"exact_rational":True,"measured":False}

def reconcile_ledger_forks(branch_a, branch_b):
    """Detect divergent checkpoint tails after a shared checkpoint; never merge automatically."""
    def index_chain(chain):
        indexed={}
        previous=None
        for item in chain:
            digest=item.get("checkpoint_sha256")
            if not isinstance(digest,str) or len(digest)!=64 or digest in indexed:
                return None
            if item.get("previous_checkpoint_sha256")!=previous:
                return None
            indexed[digest]=item
            previous=digest
        return indexed
    a=index_chain(branch_a); b=index_chain(branch_b)
    if a is None or b is None:
        return {"valid":False,"reason":"invalid_or_broken_checkpoint_chain","auto_merged":False,"measured":False}
    common=[item["checkpoint_sha256"] for item in branch_a if item["checkpoint_sha256"] in b]
    if not common:
        return {"valid":False,"reason":"no_common_ancestor","auto_merged":False,"measured":False}
    ancestor=common[-1]
    a_tail=[x["checkpoint_sha256"] for x in branch_a if x["checkpoint_sha256"]!=ancestor and branch_a.index(x)>next(i for i,v in enumerate(branch_a) if v["checkpoint_sha256"]==ancestor)]
    b_tail=[x["checkpoint_sha256"] for x in branch_b if x["checkpoint_sha256"]!=ancestor and branch_b.index(x)>next(i for i,v in enumerate(branch_b) if v["checkpoint_sha256"]==ancestor)]
    same_tail=a_tail==b_tail
    return {"valid":True,"common_ancestor_sha256":ancestor,"branch_a_tail":a_tail,"branch_b_tail":b_tail,
            "diverged":not same_tail,"reason":"divergent_tails_require_manual_reconciliation" if not same_tail else None,
            "auto_merged":False,"external_trust_anchor":False,"measured":False}

def propagate_calibration_interpolation_uncertainty(points, query, correlation_matrix=None):
    """Propagate endpoint standard uncertainties through linear interpolation; no covariance is invented."""
    import math
    try:
        x=float(query)
        rows=[(float(p["input"]),float(p["output"]),float(p["standard_uncertainty"])) for p in points]
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_calibration_uncertainty_input","measured":False}
    n=len(rows)
    if n<2 or not math.isfinite(x) or any(not all(math.isfinite(v) for v in r) or r[2]<0 for r in rows):
        return {"valid":False,"reason":"invalid_or_insufficient_uncertainty_points","measured":False}
    if any(rows[i][0]>=rows[i+1][0] for i in range(n-1)):
        return {"valid":False,"reason":"calibration_inputs_not_strictly_increasing","measured":False}
    if x<rows[0][0] or x>rows[-1][0]:
        return {"valid":False,"reason":"extrapolation_forbidden","measured":False}
    if correlation_matrix is None:
        return {"valid":False,"reason":"covariance_assumption_required","measured":False}
    try:
        if len(correlation_matrix)!=n or any(len(r)!=n for r in correlation_matrix):
            return {"valid":False,"reason":"covariance_dimension_mismatch","measured":False}
        c=[[float(v) for v in row] for row in correlation_matrix]
        if any(not math.isfinite(v) or abs(v)>1 for row in c for v in row):
            return {"valid":False,"reason":"invalid_correlation_matrix","measured":False}
        if any(abs(c[i][j]-c[j][i])>1e-10 for i in range(n) for j in range(n)) or any(abs(c[i][i]-1)>1e-10 for i in range(n)):
            return {"valid":False,"reason":"correlation_matrix_not_symmetric_unit_diagonal","measured":False}
    except (TypeError,ValueError,IndexError):
        return {"valid":False,"reason":"invalid_correlation_matrix","measured":False}
    # Semidefinite Cholesky check with zero-pivot consistency.
    l=[[0.0]*n for _ in range(n)]
    for i in range(n):
        for j in range(i+1):
            residual=c[i][j]-sum(l[i][k]*l[j][k] for k in range(j))
            if i==j:
                if residual < -1e-9: return {"valid":False,"reason":"correlation_matrix_not_positive_semidefinite","measured":False}
                l[i][j]=math.sqrt(max(0.0,residual))
            elif l[j][j]>1e-12: l[i][j]=residual/l[j][j]
            elif abs(residual)>1e-9: return {"valid":False,"reason":"correlation_matrix_not_positive_semidefinite","measured":False}
    segment=None
    for i in range(n-1):
        x0,y0,u0=rows[i]; x1,y1,u1=rows[i+1]
        if x0<=x<=x1:
            t=(x-x0)/(x1-x0); weights=[0.0]*n; weights[i]=1-t; weights[i+1]=t
            segment=(i,i+1); output=y0*(1-t)+y1*t; break
    variance=sum(weights[i]*weights[j]*c[i][j]*rows[i][2]*rows[j][2] for i in range(n) for j in range(n))
    if variance < -1e-10: return {"valid":False,"reason":"negative_propagated_variance","measured":False}
    return {"valid":True,"output":output,"standard_uncertainty":math.sqrt(max(0.0,variance)),
            "segment":list(segment),"weights":weights,"covariance_assumption":"explicit_correlation_matrix",
            "measured":False,"physical_measurement":None}

def align_channel_sequence_epochs(channels, *, max_skew_ms):
    """Validate channel-local monotone sequences and epoch identity without reordering records."""
    import math
    try: limit=float(max_skew_ms)
    except (TypeError,ValueError): return {"valid":False,"reason":"invalid_skew_limit","measured":False}
    if not math.isfinite(limit) or limit<0 or not isinstance(channels,list) or not channels:
        return {"valid":False,"reason":"invalid_skew_limit_or_empty_channels","measured":False}
    from datetime import datetime
    names=set(); all_times=[]; gaps={}; sequence_ends={}
    for channel in channels:
        try:
            name=str(channel["channel"]); rows=channel["records"]
            if not name or name in names or not isinstance(rows,list) or not rows: raise ValueError()
            names.add(name); previous=None; channel_gaps=[]; epochs=set()
            for row in rows:
                seq=row["sequence"]; epoch=str(row["epoch_id"])
                stamp=datetime.fromisoformat(str(row["utc"]).replace("Z","+00:00"))
                if isinstance(seq,bool) or not isinstance(seq,int) or seq<0 or stamp.tzinfo is None or not epoch: raise ValueError()
                if previous is not None:
                    if seq<=previous: return {"valid":False,"reason":"nonmonotonic_channel_sequence","channel":name,"measured":False}
                    if seq>previous+1: channel_gaps.extend(range(previous+1,seq))
                previous=seq; epochs.add(epoch); all_times.append(stamp.timestamp()*1000.0)
            if len(epochs)!=1: return {"valid":False,"reason":"mixed_epoch_within_channel","channel":name,"measured":False}
            gaps[name]=channel_gaps; sequence_ends[name]=previous
        except (KeyError,TypeError,ValueError):
            return {"valid":False,"reason":"invalid_channel_sequence_record","measured":False}
    # All channel tails must refer to the same acquisition epoch.
    epoch_ids=set()
    for ch in channels:
        epoch_ids.add(str(ch["records"][-1]["epoch_id"]))
    if len(epoch_ids)!=1: return {"valid":False,"reason":"channel_epoch_mismatch","measured":False}
    skew=max(all_times)-min(all_times)
    return {"valid":skew<=limit,"coherent":skew<=limit,"epoch_id":next(iter(epoch_ids)),
            "sequence_gaps":gaps,"sequence_ends":sequence_ends,"max_skew_ms":skew,
            "reason":None if skew<=limit else "channel_skew_exceeded",
            "source_order_preserved":True,"records_reordered":False,"measured":False}

def digest_unit_registry(registry, version):
    """Create a stable digest for a versioned unit registry."""
    import hashlib,json
    if not isinstance(version,str) or not version.strip() or not isinstance(registry,dict) or not registry:
        return {"valid":False,"reason":"registry_version_and_definitions_required","measured":False}
    try: payload=json.dumps(registry,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode("utf-8")
    except (TypeError,ValueError): return {"valid":False,"reason":"registry_not_canonicalizable","measured":False}
    return {"valid":True,"registry_version":version,"registry_sha256":hashlib.sha256(payload).hexdigest(),
            "canonicalization":"json-sort-keys-compact-utf8-v1","measured":False}

def convert_with_versioned_registry(value, source_unit, target_unit, registry_envelope):
    """Require a versioned, digest-matching registry before dimensional conversion."""
    import hashlib,json
    try:
        registry=registry_envelope["definitions"]; version=registry_envelope["version"]; expected=registry_envelope["sha256"]
    except (KeyError,TypeError): return {"valid":False,"reason":"registry_envelope_incomplete","measured":False}
    actual=digest_unit_registry(registry,version)
    if not actual["valid"]: return actual
    if not isinstance(expected,str) or actual["registry_sha256"]!=expected:
        return {"valid":False,"reason":"registry_digest_mismatch","measured":False}
    result=convert_dimensionally(value,source_unit,target_unit,registry)
    result["registry_version"]=version; result["registry_sha256"]=actual["registry_sha256"]
    return result

def canonicalize_ledger_checkpoint(payload, *, canonicalization_version="json-c14n-v1", digest_algorithm="sha256"):
    """Version canonical JSON and digest metadata; reject ambiguous encodings and unsupported algorithms."""
    import hashlib,json
    if canonicalization_version!="json-c14n-v1" or digest_algorithm!="sha256":
        return {"valid":False,"reason":"unsupported_canonicalization_or_digest","measured":False}
    if not isinstance(payload,dict):
        return {"valid":False,"reason":"checkpoint_payload_must_be_object","measured":False}
    try:
        encoded=json.dumps(payload,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode("utf-8")
    except (TypeError,ValueError):
        return {"valid":False,"reason":"ambiguous_or_noncanonical_payload","measured":False}
    return {"valid":True,"canonicalization_version":canonicalization_version,"digest_algorithm":digest_algorithm,
            "canonical_utf8":encoded.decode("utf-8"),"checkpoint_sha256":hashlib.sha256(encoded).hexdigest(),"measured":False}

def verify_canonical_ledger_checkpoint(record):
    """Recompute a checkpoint digest only under the declared supported canonicalization contract."""
    try:
        result=canonicalize_ledger_checkpoint(record["payload"],canonicalization_version=record["canonicalization_version"],
                                              digest_algorithm=record["digest_algorithm"])
    except (KeyError,TypeError):
        return {"valid":False,"reason":"checkpoint_canonicalization_metadata_missing","measured":False}
    if not result["valid"]: return result
    if result["checkpoint_sha256"]!=record.get("checkpoint_sha256"):
        return {"valid":False,"reason":"checkpoint_digest_mismatch","measured":False}
    return {"valid":True,"checkpoint_sha256":result["checkpoint_sha256"],"canonicalization_version":result["canonicalization_version"],
            "digest_algorithm":result["digest_algorithm"],"measured":False}

def validate_synthetic_certificate_chain(certificates, trusted_anchor_ids):
    """Check synthetic issuer/subject linkage and named anchor membership; not cryptographic PKI validation."""
    if not isinstance(certificates,list) or not certificates or not isinstance(trusted_anchor_ids,(list,tuple,set)):
        return {"valid":False,"reason":"certificate_chain_and_anchor_ids_required","pki_trust":False,"measured":False}
    seen=set()
    for cert in certificates:
        try:
            cid=str(cert["certificate_id"]); subject=str(cert["subject"]); issuer=str(cert["issuer"])
            if not cid or not subject or not issuer or cid in seen: raise ValueError()
            seen.add(cid)
        except (KeyError,TypeError,ValueError):
            return {"valid":False,"reason":"invalid_certificate_identity_or_duplicate","pki_trust":False,"measured":False}
    for i in range(len(certificates)-1):
        if certificates[i]["issuer"]!=certificates[i+1]["subject"]:
            return {"valid":False,"reason":"issuer_subject_link_mismatch","pki_trust":False,"measured":False}
    anchor=certificates[-1]
    anchor_id=anchor.get("trust_anchor_id")
    if not isinstance(anchor_id,str) or anchor_id not in trusted_anchor_ids:
        return {"valid":False,"reason":"untrusted_anchor_identifier","pki_trust":False,"measured":False}
    if anchor["issuer"]!=anchor["subject"]:
        return {"valid":False,"reason":"terminal_anchor_not_self_issued","pki_trust":False,"measured":False}
    return {"valid":True,"certificate_ids":[c["certificate_id"] for c in certificates],
            "trust_anchor_id":anchor_id,"issuer_subject_links_checked":len(certificates)-1,
            "synthetic_structure_only":True,"pki_trust":False,"external_signature_verification":None,"measured":False}

def propagate_with_versioned_covariance_model(points, query, model):
    """Require a revision-bound, unit-bound, versioned covariance model before uncertainty propagation."""
    import hashlib,json
    try:
        version=model["model_version"]; revision=model["calibration_revision"]
        input_unit=model["input_unit"]; output_unit=model["output_unit"]
        point_ids=model["point_ids"]; corr=model["correlation_matrix"]
    except (KeyError,TypeError):
        return {"valid":False,"reason":"covariance_model_metadata_missing","measured":False}
    if not isinstance(version,str) or not version.strip() or not isinstance(revision,str) or not revision.strip():
        return {"valid":False,"reason":"covariance_model_version_or_revision_missing","measured":False}
    if not isinstance(points,list) or len(points)<2 or not isinstance(point_ids,list) or len(point_ids)!=len(points):
        return {"valid":False,"reason":"covariance_model_point_binding_mismatch","measured":False}
    ids=[]
    for p in points:
        if p.get("calibration_revision")!=revision or p.get("input_unit")!=input_unit or p.get("output_unit")!=output_unit:
            return {"valid":False,"reason":"stale_or_dimensionally_inconsistent_covariance_model","measured":False}
        ids.append(p.get("id"))
    if ids!=point_ids or any(not isinstance(x,str) or not x for x in ids):
        return {"valid":False,"reason":"covariance_model_point_binding_mismatch","measured":False}
    try:
        canonical=json.dumps({"model_version":version,"calibration_revision":revision,"input_unit":input_unit,
            "output_unit":output_unit,"point_ids":point_ids,"correlation_matrix":corr},
            sort_keys=True,separators=(",",":"),allow_nan=False).encode("utf-8")
    except (TypeError,ValueError):
        return {"valid":False,"reason":"covariance_model_not_canonicalizable","measured":False}
    digest=hashlib.sha256(canonical).hexdigest()
    result=propagate_calibration_interpolation_uncertainty(points,query,corr)
    if not result.get("valid"): return result
    result.update({"covariance_model_version":version,"calibration_revision":revision,
        "input_unit":input_unit,"output_unit":output_unit,"covariance_model_sha256":digest,
        "measured":False,"physical_measurement":None})
    return result

def validate_channel_sequence_resets_and_rollovers(records, *, counter_modulus=None):
    """Validate explicit reset/rollover markers while preserving source order and recording gaps."""
    if not isinstance(records,list) or not records:
        return {"valid":False,"reason":"sequence_records_required","measured":False}
    if counter_modulus is not None and (isinstance(counter_modulus,bool) or not isinstance(counter_modulus,int) or counter_modulus<2):
        return {"valid":False,"reason":"invalid_counter_modulus","measured":False}
    gaps=[]; events=[]; previous=None; previous_epoch=None
    for index,row in enumerate(records):
        try:
            seq=row["sequence"]; epoch=row["sequence_epoch"]
            reset=row.get("sequence_reset",False); rollover=row.get("counter_rollover",False)
            if isinstance(seq,bool) or not isinstance(seq,int) or seq<0 or not isinstance(epoch,str) or not epoch:
                raise ValueError()
            if not isinstance(reset,bool) or not isinstance(rollover,bool) or (reset and rollover):
                return {"valid":False,"reason":"ambiguous_sequence_discontinuity_marker","record_index":index,"measured":False}
            if previous is not None:
                if reset:
                    if epoch==previous_epoch or seq>=previous:
                        return {"valid":False,"reason":"invalid_sequence_reset_transition","record_index":index,"measured":False}
                    events.append({"index":index,"kind":"reset","from_epoch":previous_epoch,"to_epoch":epoch})
                elif rollover:
                    if counter_modulus is None or epoch!=previous_epoch or previous>=counter_modulus or seq>=previous or previous<counter_modulus-1 or seq>1:
                        return {"valid":False,"reason":"invalid_counter_rollover_transition","record_index":index,"measured":False}
                    events.append({"index":index,"kind":"rollover","modulus":counter_modulus})
                else:
                    if epoch!=previous_epoch:
                        return {"valid":False,"reason":"unmarked_sequence_epoch_change","record_index":index,"measured":False}
                    if seq<=previous:
                        return {"valid":False,"reason":"unmarked_sequence_decrease","record_index":index,"measured":False}
                    if seq>previous+1: gaps.extend(range(previous+1,seq))
            elif reset or rollover:
                return {"valid":False,"reason":"marker_without_preceding_sequence","record_index":index,"measured":False}
            previous=seq; previous_epoch=epoch
        except (KeyError,TypeError,ValueError):
            return {"valid":False,"reason":"invalid_sequence_record","record_index":index,"measured":False}
    return {"valid":True,"sequence_gaps":gaps,"events":events,"source_order_preserved":True,
        "records_reordered":False,"measured":False}

def validate_derived_unit_dimension_algebra(registry, version):
    """Resolve base and derived unit dimensions/factors using exact rational arithmetic."""
    from fractions import Fraction
    if not isinstance(version,str) or not version.strip() or not isinstance(registry,dict) or not registry:
        return {"valid":False,"reason":"versioned_unit_registry_required","measured":False}
    resolved={}; visiting=set()
    def resolve(name):
        if name in resolved: return resolved[name]
        if name in visiting: raise ValueError("derived_unit_cycle")
        if name not in registry: raise KeyError("unknown_component_unit")
        visiting.add(name); item=registry[name]
        dim=item.get("dimension")
        if isinstance(dim,dict):
            if any(not isinstance(k,str) or isinstance(v,bool) or not isinstance(v,int) for k,v in dim.items()):
                raise ValueError("invalid_base_dimension_vector")
            factor=Fraction(item["factor_num"],item["factor_den"])
            if factor<=0: raise ValueError("invalid_base_unit_factor")
            result=(dict(dim),factor)
        else:
            components=item.get("components")
            if not isinstance(components,list) or not components: raise ValueError("derived_components_required")
            total={}; factor=Fraction(1,1)
            for comp in components:
                unit=comp.get("unit"); exponent=comp.get("exponent")
                if isinstance(exponent,bool) or not isinstance(exponent,int): raise ValueError("invalid_derived_exponent")
                child_dim,child_factor=resolve(unit)
                for key,power in child_dim.items(): total[key]=total.get(key,0)+power*exponent
                factor*=child_factor**exponent
            expected=item.get("dimension_vector")
            normalized={k:v for k,v in total.items() if v}
            if expected!=normalized: raise ValueError("derived_dimension_vector_mismatch")
            declared=Fraction(item["factor_num"],item["factor_den"])
            if declared!=factor: raise ValueError("derived_factor_mismatch")
            result=(normalized,factor)
        visiting.remove(name); resolved[name]=result; return result
    try:
        for name in registry: resolve(name)
    except KeyError as e: return {"valid":False,"reason":str(e.args[0]),"measured":False}
    except (ValueError,TypeError,ZeroDivisionError) as e: return {"valid":False,"reason":str(e) or "invalid_unit_definition","measured":False}
    import hashlib,json
    try: raw=json.dumps(registry,sort_keys=True,separators=(",",":"),allow_nan=False).encode("utf-8")
    except (TypeError,ValueError): return {"valid":False,"reason":"unit_registry_not_canonicalizable","measured":False}
    return {"valid":True,"registry_version":version,"registry_sha256":hashlib.sha256(raw).hexdigest(),
        "resolved_units":{k:{"dimension_vector":v[0],"factor_num":v[1].numerator,"factor_den":v[1].denominator} for k,v in resolved.items()},
        "measured":False}

def build_domain_separated_checkpoint(payload, *, schema_id, object_type, canonicalization_version="json-c14n-v1"):
    """Hash checkpoint bytes with explicit schema and object-type domain separation."""
    import hashlib
    if not isinstance(schema_id,str) or not schema_id.strip() or not isinstance(object_type,str) or not object_type.strip():
        return {"valid":False,"reason":"checkpoint_domain_metadata_required","measured":False}
    canonical=canonicalize_ledger_checkpoint(payload,canonicalization_version=canonicalization_version,digest_algorithm="sha256")
    if not canonical["valid"]: return canonical
    domain=("HEAVENZFIRE-LEDGER\\0"+schema_id+"\\0"+object_type+"\\0"+canonicalization_version+"\\0").encode("utf-8")
    digest=hashlib.sha256(domain+canonical["canonical_utf8"].encode("utf-8")).hexdigest()
    return {"valid":True,"schema_id":schema_id,"object_type":object_type,"canonicalization_version":canonicalization_version,
        "digest_algorithm":"sha256","checkpoint_sha256":digest,"measured":False}

def verify_domain_separated_checkpoint(record):
    try:
        result=build_domain_separated_checkpoint(record["payload"],schema_id=record["schema_id"],
            object_type=record["object_type"],canonicalization_version=record["canonicalization_version"])
    except (KeyError,TypeError):
        return {"valid":False,"reason":"checkpoint_domain_metadata_missing","measured":False}
    if not result["valid"]: return result
    if result["checkpoint_sha256"]!=record.get("checkpoint_sha256"):
        return {"valid":False,"reason":"checkpoint_domain_digest_mismatch","measured":False}
    return result

def validate_certificate_chain_validity_and_revocation(certificates, trusted_anchor_ids, sample_utc):
    """Check synthetic chain structure, validity intervals, and revocation chronology; no external PKI claim."""
    from datetime import datetime
    structural=validate_synthetic_certificate_chain(certificates,trusted_anchor_ids)
    if not structural["valid"]: return structural
    try:
        sample=datetime.fromisoformat(str(sample_utc).replace("Z","+00:00"))
        if sample.tzinfo is None: raise ValueError()
        for index,cert in enumerate(certificates):
            start=datetime.fromisoformat(str(cert["not_before_utc"]).replace("Z","+00:00"))
            end=datetime.fromisoformat(str(cert["not_after_utc"]).replace("Z","+00:00"))
            if start.tzinfo is None or end.tzinfo is None or start>=end:
                return {"valid":False,"reason":"invalid_certificate_validity_interval","certificate_index":index,"pki_trust":False,"measured":False}
            if sample<start or sample>end:
                return {"valid":False,"reason":"certificate_outside_validity_interval","certificate_index":index,"pki_trust":False,"measured":False}
            revoked=cert.get("revoked_at_utc")
            if revoked is not None:
                revocation=datetime.fromisoformat(str(revoked).replace("Z","+00:00"))
                if revocation.tzinfo is None or revocation<start or revocation>end:
                    return {"valid":False,"reason":"revocation_outside_certificate_validity","certificate_index":index,"pki_trust":False,"measured":False}
                if revocation<=sample:
                    return {"valid":False,"reason":"certificate_revoked_at_sample_time","certificate_index":index,"pki_trust":False,"measured":False}
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_certificate_time_metadata","pki_trust":False,"measured":False}
    return {"valid":True,"certificate_ids":structural["certificate_ids"],"trust_anchor_id":structural["trust_anchor_id"],
        "validity_checked_for_all_chain_members":True,"revocation_checked_for_all_chain_members":True,
        "synthetic_structure_only":True,"pki_trust":False,"external_signature_verification":None,"measured":False}


def validate_covariance_psd_scale_aware(matrix, *, relative_tolerance=1e-10, condition_limit=1e12):
    """Scale-aware PSD/conditioning guard for synthetic covariance matrices."""
    import math
    if not isinstance(matrix,list) or not matrix or any(not isinstance(row,list) or len(row)!=len(matrix) for row in matrix):
        return {"valid":False,"reason":"covariance_dimension_mismatch","measured":False}
    n=len(matrix)
    try: a=[[float(v) for v in row] for row in matrix]
    except (TypeError,ValueError): return {"valid":False,"reason":"covariance_nonfinite_or_invalid","measured":False}
    if any(not math.isfinite(v) for row in a for v in row):
        return {"valid":False,"reason":"covariance_nonfinite_or_invalid","measured":False}
    scale=max((abs(a[i][i]) for i in range(n)),default=0.0)
    if scale==0:
        if any(abs(v)>0 for row in a for v in row): return {"valid":False,"reason":"covariance_zero_scale_with_nonzero_terms","measured":False}
        return {"valid":True,"scale":0.0,"minimum_pivot_scaled":0.0,"condition_proxy":1.0,"measured":False}
    if any(a[i][i]<0 for i in range(n)) or any(abs(a[i][j]-a[j][i])>relative_tolerance*scale for i in range(n) for j in range(n)):
        return {"valid":False,"reason":"covariance_not_symmetric_positive_diagonal","measured":False}
    positive_diagonal=[a[i][i]/scale for i in range(n) if a[i][i]>0]
    diagonal_condition=(max(positive_diagonal)/min(positive_diagonal)) if positive_diagonal else 1.0
    if diagonal_condition>condition_limit:
        return {"valid":False,"reason":"covariance_ill_conditioned","condition_proxy":diagonal_condition,"measured":False}
    a=[[v/scale for v in row] for row in a]
    pivots=[]
    for k in range(n):
        pivot=a[k][k]
        pivots.append(pivot)
        if pivot < -relative_tolerance:
            return {"valid":False,"reason":"covariance_not_positive_semidefinite","minimum_pivot_scaled":min(pivots),"measured":False}
        if abs(pivot)<=relative_tolerance:
            if any(abs(a[i][k])>relative_tolerance*10 for i in range(k+1,n)):
                return {"valid":False,"reason":"covariance_not_positive_semidefinite","minimum_pivot_scaled":min(pivots),"measured":False}
            continue
        for i in range(k+1,n):
            for j in range(k+1,n):
                a[i][j]-=a[i][k]*a[k][j]/pivot
    positive=[p for p in pivots if p>relative_tolerance]
    condition_proxy=(max(positive)/min(positive)) if positive else 1.0
    if condition_proxy>condition_limit:
        return {"valid":False,"reason":"covariance_ill_conditioned","condition_proxy":condition_proxy,"measured":False}
    return {"valid":True,"scale":scale,"minimum_pivot_scaled":min(pivots),"condition_proxy":condition_proxy,"relative_tolerance":relative_tolerance,"measured":False}


def validate_channel_reset_epoch_provenance(records, authorized_reset_authorities):
    """Require explicit authority and unique provenance for each synthetic reset event."""
    if not isinstance(records,list) or not isinstance(authorized_reset_authorities,(list,set,tuple)):
        return {"valid":False,"reason":"invalid_reset_provenance_input","measured":False}
    seen=set(); previous_epoch=None; events=[]
    for index,record in enumerate(records):
        if not isinstance(record,dict) or not isinstance(record.get("sequence_epoch"),str) or not record["sequence_epoch"]:
            return {"valid":False,"reason":"missing_sequence_epoch","record_index":index,"measured":False}
        epoch=record["sequence_epoch"]
        if index and epoch!=previous_epoch:
            authority=record.get("reset_authority_id"); event_id=record.get("reset_event_id")
            provenance=record.get("reset_epoch_provenance")
            if not record.get("sequence_reset"):
                return {"valid":False,"reason":"unmarked_epoch_transition","record_index":index,"measured":False}
            if not authority or authority not in authorized_reset_authorities or not event_id or provenance!=epoch:
                return {"valid":False,"reason":"unproven_reset_event","record_index":index,"measured":False}
            if event_id in seen:
                return {"valid":False,"reason":"duplicate_reset_event_id","record_index":index,"measured":False}
            seen.add(event_id); events.append({"record_index":index,"event_id":event_id,"authority_id":authority,"epoch":epoch})
        elif record.get("sequence_reset"):
            return {"valid":False,"reason":"reset_marker_without_epoch_transition","record_index":index,"measured":False}
        previous_epoch=epoch
    return {"valid":True,"reset_events":events,"source_order_preserved":True,"measured":False}


def build_derived_unit_dependency_lock(registry, version):
    """Create a deterministic transitive dependency lock for a synthetic unit registry."""
    import hashlib,json
    if not isinstance(version,str) or not version.strip() or not isinstance(registry,dict) or not registry:
        return {"valid":False,"reason":"versioned_unit_registry_required","measured":False}
    lock={}; visiting=set()
    def visit(name):
        if name in lock: return lock[name]["dependencies"]
        if name in visiting: raise ValueError("derived_unit_cycle")
        if name not in registry: raise KeyError("unknown_component_unit")
        visiting.add(name); item=registry[name]; deps=set()
        for component in item.get("components",[]):
            child=component.get("unit")
            deps.add(child); deps.update(visit(child))
        visiting.remove(name)
        dependency_list=sorted(deps)
        raw=json.dumps({"unit":name,"definition":item,"dependencies":dependency_list},sort_keys=True,separators=(",",":"),allow_nan=False).encode()
        lock[name]={"dependencies":dependency_list,"dependency_sha256":hashlib.sha256(raw).hexdigest()}
        return dependency_list
    try:
        for unit in sorted(registry): visit(unit)
        registry_raw=json.dumps(registry,sort_keys=True,separators=(",",":"),allow_nan=False).encode()
    except KeyError as e: return {"valid":False,"reason":str(e.args[0]),"measured":False}
    except (ValueError,TypeError,AttributeError) as e: return {"valid":False,"reason":str(e) or "invalid_registry_definition","measured":False}
    return {"valid":True,"registry_version":version,"registry_sha256":hashlib.sha256(registry_raw).hexdigest(),"unit_lock":lock,"measured":False}

def verify_derived_unit_dependency_lock(registry, version, expected_lock):
    """Reject registry version, transitive dependency, or definition drift."""
    current=build_derived_unit_dependency_lock(registry,version)
    if not current["valid"]: return current
    if not isinstance(expected_lock,dict) or expected_lock.get("registry_version")!=version:
        return {"valid":False,"reason":"unit_registry_lock_version_mismatch","measured":False}
    if current["registry_sha256"]!=expected_lock.get("registry_sha256") or current["unit_lock"]!=expected_lock.get("unit_lock"):
        return {"valid":False,"reason":"unit_registry_dependency_drift","measured":False}
    return {"valid":True,"registry_version":version,"registry_sha256":current["registry_sha256"],"measured":False}


def build_schema_migration_checkpoint(payload, *, source_schema_id, target_schema_id, migration_id, compatibility_policy, canonicalization_version="json-c14n-v1"):
    """Bind a checkpoint to an explicit schema migration contract."""
    import hashlib,json
    required=[source_schema_id,target_schema_id,migration_id,compatibility_policy]
    if any(not isinstance(v,str) or not v.strip() for v in required) or source_schema_id==target_schema_id:
        return {"valid":False,"reason":"explicit_schema_migration_identity_required","measured":False}
    canonical=canonicalize_ledger_checkpoint(payload,canonicalization_version=canonicalization_version,digest_algorithm="sha256")
    if not canonical["valid"]: return canonical
    migration={"source_schema_id":source_schema_id,"target_schema_id":target_schema_id,"migration_id":migration_id,
        "compatibility_policy":compatibility_policy,"canonicalization_version":canonicalization_version}
    domain=("HEAVENZFIRE-SCHEMA-MIGRATION\0"+json.dumps(migration,sort_keys=True,separators=(",",":"))+"\0").encode()
    digest=hashlib.sha256(domain+canonical["canonical_utf8"].encode()).hexdigest()
    return {"valid":True,**migration,"payload":payload,"checkpoint_sha256":digest,"measured":False}

def verify_schema_migration_checkpoint(record, *, expected_source_schema_id, expected_target_schema_id, expected_migration_id, allowed_compatibility_policies):
    """Require exact migration identity and an explicitly allowed compatibility policy."""
    try:
        if record["source_schema_id"]!=expected_source_schema_id or record["target_schema_id"]!=expected_target_schema_id or record["migration_id"]!=expected_migration_id:
            return {"valid":False,"reason":"schema_migration_identity_mismatch","measured":False}
        if record["compatibility_policy"] not in allowed_compatibility_policies:
            return {"valid":False,"reason":"schema_migration_policy_not_allowed","measured":False}
        rebuilt=build_schema_migration_checkpoint(record["payload"],source_schema_id=record["source_schema_id"],
            target_schema_id=record["target_schema_id"],migration_id=record["migration_id"],
            compatibility_policy=record["compatibility_policy"],canonicalization_version=record["canonicalization_version"])
    except (KeyError,TypeError):
        return {"valid":False,"reason":"schema_migration_metadata_missing","measured":False}
    if not rebuilt["valid"] or rebuilt["checkpoint_sha256"]!=record.get("checkpoint_sha256"):
        return {"valid":False,"reason":"schema_migration_digest_mismatch","measured":False}
    return {"valid":True,"migration_id":record["migration_id"],"checkpoint_sha256":rebuilt["checkpoint_sha256"],"measured":False}


def validate_certificate_revocation_evidence_binding(certificates, evidence_records, sample_utc):
    """Bind synthetic revocation decisions to unique evidence IDs and chronology; no PKI trust claim."""
    from datetime import datetime
    def parse(value):
        result=datetime.fromisoformat(str(value).replace("Z","+00:00"))
        if result.tzinfo is None: raise ValueError()
        return result
    try:
        sample=parse(sample_utc)
        certs={c["certificate_id"]:c for c in certificates}
        if len(certs)!=len(certificates) or not certs:
            return {"valid":False,"reason":"invalid_certificate_identity_set","pki_trust":False,"measured":False}
        seen_ids=set(); statuses={}; bound=[]
        for index,evidence in enumerate(evidence_records):
            evidence_id=evidence["evidence_id"]; cert_id=evidence["certificate_id"]; status=evidence["status"]
            observed=parse(evidence["observed_at_utc"])
            event=parse(evidence["event_at_utc"])
            if not evidence_id or evidence_id in seen_ids or cert_id not in certs or status not in ("revoked","not_revoked"):
                return {"valid":False,"reason":"invalid_or_duplicate_revocation_evidence_identity","evidence_index":index,"pki_trust":False,"measured":False}
            seen_ids.add(evidence_id)
            cert=certs[cert_id]; start=parse(cert["not_before_utc"]); end=parse(cert["not_after_utc"])
            if not start<=event<=observed<=sample or not start<=observed<=end or not start<=event<=end:
                return {"valid":False,"reason":"revocation_evidence_temporal_inconsistency","evidence_index":index,"pki_trust":False,"measured":False}
            if cert_id in statuses and statuses[cert_id]["status"]!=status:
                return {"valid":False,"reason":"conflicting_revocation_evidence","certificate_id":cert_id,"pki_trust":False,"measured":False}
            statuses[cert_id]={"status":status,"evidence_id":evidence_id}
            bound.append({"certificate_id":cert_id,"evidence_id":evidence_id,"status":status})
        missing=sorted(set(certs)-set(statuses))
        if missing:
            return {"valid":False,"reason":"missing_revocation_evidence","missing_certificate_ids":missing,"pki_trust":False,"measured":False}
        revoked=sorted(cert_id for cert_id,item in statuses.items() if item["status"]=="revoked")
        return {"valid":True,"evidence_bindings":bound,"revoked_certificate_ids":revoked,"synthetic_evidence_only":True,
            "pki_trust":False,"external_signature_verification":None,"measured":False}
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_revocation_evidence_metadata","pki_trust":False,"measured":False}


def assess_calibration_drift_envelope(calibration, sample_utc, *, observed_drift_ppm=None):
    """Check synthetic calibration time-validity and drift envelope; never invent measured drift."""
    import math
    from datetime import datetime
    try:
        def parse(value):
            stamp=datetime.fromisoformat(str(value).replace("Z","+00:00"))
            if stamp.tzinfo is None: raise ValueError("timezone_required")
            return stamp
        sample=parse(sample_utc); start=parse(calibration["effective_from_utc"])
        end=parse(calibration["effective_to_utc"]); reference=parse(calibration["reference_utc"])
        rate=float(calibration["drift_rate_ppm_per_day"]); bound=float(calibration["drift_bound_ppm"])
        revision=calibration["calibration_revision"]; calibration_id=calibration["calibration_id"]
    except (KeyError,TypeError,ValueError) as exc:
        reason=str(exc) if str(exc)=="timezone_required" else "invalid_calibration_drift_metadata"
        return {"valid":False,"interpolation_eligible":False,"reason":reason,"measured_drift_ppm":None,"measured":False}
    if not calibration_id or not revision or not math.isfinite(rate) or not math.isfinite(bound) or bound<0:
        return {"valid":False,"interpolation_eligible":False,"reason":"invalid_calibration_drift_metadata","measured_drift_ppm":None,"measured":False}
    if start>end or reference<start or reference>end:
        return {"valid":False,"interpolation_eligible":False,"reason":"invalid_calibration_effective_interval","measured_drift_ppm":None,"measured":False}
    if sample<start or sample>end:
        return {"valid":False,"interpolation_eligible":False,"reason":"calibration_outside_effective_interval","measured_drift_ppm":None,"measured":False}
    age_days=(sample-reference).total_seconds()/86400.0
    if age_days<0:
        return {"valid":False,"interpolation_eligible":False,"reason":"sample_precedes_calibration_reference","measured_drift_ppm":None,"measured":False}
    projected_bound=abs(rate)*age_days
    if projected_bound>bound:
        return {"valid":False,"interpolation_eligible":False,"reason":"projected_drift_exceeds_bound","projected_drift_bound_ppm":projected_bound,"drift_bound_ppm":bound,"measured_drift_ppm":None,"measured":False}
    if observed_drift_ppm is not None:
        try: observed=float(observed_drift_ppm)
        except (TypeError,ValueError): return {"valid":False,"interpolation_eligible":False,"reason":"invalid_observed_drift_value","measured_drift_ppm":None,"measured":False}
        if not math.isfinite(observed) or abs(observed)>bound:
            return {"valid":False,"interpolation_eligible":False,"reason":"observed_drift_exceeds_bound","measured_drift_ppm":None,"measured":False}
    eligible=calibration.get("interpolation_allowed") is True
    return {"valid":True,"interpolation_eligible":eligible,"reason":None if eligible else "interpolation_disabled",
        "calibration_id":calibration_id,"calibration_revision":revision,"age_days":age_days,
        "projected_drift_bound_ppm":projected_bound,"drift_bound_ppm":bound,
        "measured_drift_ppm":None,"observed_drift_input_ppm":observed_drift_ppm,"measured":False}


def assess_multichannel_clock_uncertainty(samples, covariance_ms2, *, confidence_multiplier=2.0, max_skew_ms=None):
    """Bound pairwise channel skew using an explicit PSD timestamp covariance matrix (ms^2)."""
    import math
    from datetime import datetime
    if not isinstance(samples,list) or len(samples)<2:
        return {"valid":False,"reason":"at_least_two_channels_required","measured":False}
    names=[]; times=[]
    try:
        for item in samples:
            name=item["channel"]; stamp=datetime.fromisoformat(str(item["utc"]).replace("Z","+00:00"))
            if not name or stamp.tzinfo is None: raise ValueError()
            names.append(name); times.append(stamp.timestamp()*1000.0)
        k=float(confidence_multiplier)
        limit=None if max_skew_ms is None else float(max_skew_ms)
    except (KeyError,TypeError,ValueError):
        return {"valid":False,"reason":"invalid_channel_timestamp_or_bound","measured":False}
    if len(set(names))!=len(names) or not math.isfinite(k) or k<0 or (limit is not None and (not math.isfinite(limit) or limit<0)):
        return {"valid":False,"reason":"invalid_channel_identity_or_bound","measured":False}
    if not isinstance(covariance_ms2,list) or len(covariance_ms2)!=len(samples) or any(not isinstance(row,list) or len(row)!=len(samples) for row in covariance_ms2):
        return {"valid":False,"reason":"timestamp_covariance_dimension_mismatch","measured":False}
    psd=validate_covariance_psd_scale_aware(covariance_ms2)
    if not psd["valid"]:
        return {"valid":False,"reason":"timestamp_covariance_not_positive_semidefinite","covariance_reason":psd.get("reason"),"measured":False}
    cov=[[float(v) for v in row] for row in covariance_ms2]
    pairs=[]; worst=0.0
    for i in range(len(samples)):
        for j in range(i+1,len(samples)):
            variance=cov[i][i]+cov[j][j]-2.0*cov[i][j]
            if variance < -1e-10:
                return {"valid":False,"reason":"negative_pairwise_clock_variance","measured":False}
            uncertainty=math.sqrt(max(0.0,variance))
            skew=abs(times[i]-times[j]); upper=skew+k*uncertainty
            worst=max(worst,upper)
            pairs.append({"channels":[names[i],names[j]],"observed_skew_ms":skew,
                "difference_standard_uncertainty_ms":uncertainty,"upper_bound_skew_ms":upper})
    within=limit is None or worst<=limit
    return {"valid":True,"coherent":within,"max_upper_bound_skew_ms":worst,"max_skew_limit_ms":limit,
        "pairs":pairs,"covariance_units":"ms^2","confidence_multiplier":k,
        "physical_measurement":None,"measured":False}


def build_acquisition_provenance_hash_chain(records):
    """Build a deterministic, source/epoch/calibration-bound synthetic acquisition hash chain."""
    import hashlib
    if not isinstance(records,list) or not records:
        return {"valid":False,"reason":"nonempty_acquisition_batch_required","measured":False}
    chain=[]; seen_ids=set(); seen_sequences={}; previous=None
    required=("record_id","source_id","instrument_id","sequence_epoch","sequence","calibration_revision","payload_sha256")
    for index,record in enumerate(records):
        if not isinstance(record,dict) or any(k not in record for k in required):
            return {"valid":False,"reason":"missing_acquisition_provenance_field","record_index":index,"measured":False}
        rid=record["record_id"]; source=record["source_id"]; instrument=record["instrument_id"]
        epoch=record["sequence_epoch"]; seq=record["sequence"]; revision=record["calibration_revision"]; payload=record["payload_sha256"]
        if not all(isinstance(v,str) and v for v in (rid,source,instrument,epoch,revision)) or not isinstance(seq,int) or seq<0:
            return {"valid":False,"reason":"invalid_acquisition_identity_or_sequence","record_index":index,"measured":False}
        if not isinstance(payload,str) or len(payload)!=64 or any(c not in "0123456789abcdef" for c in payload):
            return {"valid":False,"reason":"invalid_acquisition_payload_digest","record_index":index,"measured":False}
        key=(source,epoch)
        if rid in seen_ids or (key in seen_sequences and seq<=seen_sequences[key]):
            return {"valid":False,"reason":"acquisition_replay_or_sequence_regression","record_index":index,"measured":False}
        seen_ids.add(rid); seen_sequences[key]=seq
        body={k:record[k] for k in required}
        body["previous_digest"]=previous
        digest=hashlib.sha256(_canon(body)).hexdigest()
        chain.append({**body,"digest":digest})
        previous=digest
    return {"valid":True,"chain":chain,"chain_head":previous,"record_count":len(chain),"measured":False}

def verify_acquisition_provenance_hash_chain(chain):
    """Verify every link, source sequence and record identity; detect tampering and replay."""
    import hashlib
    if not isinstance(chain,list) or not chain:
        return {"valid":False,"reason":"nonempty_acquisition_chain_required","measured":False}
    seen_ids=set(); seen_sequences={}; previous=None
    required=("record_id","source_id","instrument_id","sequence_epoch","sequence","calibration_revision","payload_sha256")
    for index,record in enumerate(chain):
        if not isinstance(record,dict) or any(k not in record for k in required+("previous_digest","digest")):
            return {"valid":False,"reason":"incomplete_acquisition_chain_record","record_index":index,"measured":False}
        body={k:record[k] for k in required}; body["previous_digest"]=record["previous_digest"]
        expected=hashlib.sha256(_canon(body)).hexdigest()
        if record["previous_digest"]!=previous or record["digest"]!=expected:
            return {"valid":False,"reason":"acquisition_chain_link_or_digest_mismatch","record_index":index,"measured":False}
        key=(record["source_id"],record["sequence_epoch"]); seq=record["sequence"]; rid=record["record_id"]
        if rid in seen_ids or not isinstance(seq,int) or (key in seen_sequences and seq<=seen_sequences[key]):
            return {"valid":False,"reason":"acquisition_replay_or_sequence_regression","record_index":index,"measured":False}
        seen_ids.add(rid); seen_sequences[key]=seq; previous=expected
    return {"valid":True,"chain_head":previous,"record_count":len(chain),"measured":False}


def build_retention_lifecycle_proof(entry_hashes, index, *, checkpoint_id, schema_version, retention_generation, retained_from_index, retained_to_index):
    """Build an inclusion proof scoped to a specific retained checkpoint window."""
    if not isinstance(checkpoint_id,str) or not checkpoint_id or not isinstance(schema_version,str) or not schema_version:
        return {"valid":False,"reason":"checkpoint_and_schema_identity_required","measured":False}
    if not isinstance(retention_generation,int) or retention_generation<0:
        return {"valid":False,"reason":"invalid_retention_generation","measured":False}
    if not isinstance(retained_from_index,int) or not isinstance(retained_to_index,int) or retained_from_index<0 or retained_to_index<retained_from_index or retained_to_index>=len(entry_hashes):
        return {"valid":False,"reason":"invalid_retention_window","measured":False}
    if not isinstance(index,int) or index<retained_from_index or index>retained_to_index:
        return {"valid":False,"reason":"entry_outside_retention_window","measured":False}
    proof=build_retained_inclusion_proof(entry_hashes[retained_from_index:retained_to_index+1],index-retained_from_index)
    if not proof["valid"]: return proof
    return {"valid":True,"checkpoint_id":checkpoint_id,"schema_version":schema_version,
        "retention_generation":retention_generation,"retained_from_index":retained_from_index,
        "retained_to_index":retained_to_index,"absolute_leaf_index":index,
        "retained_leaf_count":retained_to_index-retained_from_index+1,
        "inclusion_proof":proof,"measured":False}

def verify_retention_lifecycle_proof(record, *, expected_checkpoint_id, expected_schema_version, expected_retention_generation):
    """Reject stale checkpoint/schema/retention generations and invalid inclusion paths."""
    if not isinstance(record,dict) or not record.get("valid"):
        return {"valid":False,"reason":"invalid_retention_proof_envelope","measured":False}
    if record.get("checkpoint_id")!=expected_checkpoint_id or record.get("schema_version")!=expected_schema_version:
        return {"valid":False,"reason":"stale_checkpoint_or_schema_identity","measured":False}
    if record.get("retention_generation")!=expected_retention_generation:
        return {"valid":False,"reason":"stale_retention_generation","measured":False}
    lo=record.get("retained_from_index"); hi=record.get("retained_to_index"); absolute=record.get("absolute_leaf_index")
    if not all(isinstance(v,int) for v in (lo,hi,absolute)) or lo<0 or hi<lo or not lo<=absolute<=hi:
        return {"valid":False,"reason":"invalid_retention_window_metadata","measured":False}
    proof=record.get("inclusion_proof",{})
    if not proof.get("valid") or proof.get("leaf_index")!=absolute-lo or proof.get("leaf_count")!=hi-lo+1:
        return {"valid":False,"reason":"retention_proof_window_mismatch","measured":False}
    checked=verify_retained_inclusion_proof(proof)
    if not checked["valid"]: return {"valid":False,"reason":"retention_inclusion_path_invalid","measured":False}
    return {"valid":True,"checkpoint_id":expected_checkpoint_id,"schema_version":expected_schema_version,
        "retention_generation":expected_retention_generation,"absolute_leaf_index":absolute,"measured":False}


def validate_certificate_status_freshness(certificate, evidence, sample_utc, *, max_age_seconds):
    """Validate synthetic certificate-status evidence identity, chronology, and freshness."""
    from datetime import datetime
    import math
    def parse(value):
        stamp=datetime.fromisoformat(str(value).replace("Z","+00:00"))
        if stamp.tzinfo is None: raise ValueError("timezone_required")
        return stamp
    try:
        sample=parse(sample_utc); observed=parse(evidence["observed_at_utc"]); event=parse(evidence["event_at_utc"])
        cert_id=certificate["certificate_id"]; evidence_cert_id=evidence["certificate_id"]
        evidence_id=evidence["evidence_id"]; status=evidence["status"]; max_age=float(max_age_seconds)
    except (KeyError,TypeError,ValueError) as exc:
        reason=str(exc) if str(exc)=="timezone_required" else "invalid_certificate_status_evidence"
        return {"valid":False,"reason":reason,"pki_trust":False,"measured":False}
    if not cert_id or evidence_cert_id!=cert_id or not evidence_id or status not in ("good","revoked"):
        return {"valid":False,"reason":"certificate_status_identity_or_value_mismatch","pki_trust":False,"measured":False}
    if not math.isfinite(max_age) or max_age<0:
        return {"valid":False,"reason":"invalid_status_freshness_window","pki_trust":False,"measured":False}
    if event>observed or observed>sample:
        return {"valid":False,"reason":"certificate_status_evidence_future_or_reversed","pki_trust":False,"measured":False}
    age=(sample-observed).total_seconds()
    if age>max_age:
        return {"valid":False,"reason":"certificate_status_evidence_stale","evidence_age_seconds":age,"max_age_seconds":max_age,"pki_trust":False,"measured":False}
    validity=validate_certificate_status(certificate,sample_utc)
    if status=="revoked":
        return {"valid":True,"status":"revoked","evidence_id":evidence_id,"evidence_age_seconds":age,
            "certificate_usable":False,"pki_trust":False,"external_signature_verification":None,"measured":False}
    if not validity["valid"]:
        return {"valid":False,"reason":"status_evidence_conflicts_with_certificate_validity","certificate_reason":validity.get("reason"),"pki_trust":False,"measured":False}
    return {"valid":True,"status":"good","evidence_id":evidence_id,"evidence_age_seconds":age,
        "certificate_usable":True,"pki_trust":False,"external_signature_verification":None,"measured":False}
