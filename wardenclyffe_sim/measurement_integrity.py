"""Measurement provenance and clock-integrity checks; no sensor acquisition."""
from __future__ import annotations
from datetime import datetime, timezone
import re
from statistics import median

def _utc(value):
 try:
  d=datetime.fromisoformat(value.replace("Z","+00:00"))
  return d if d.tzinfo is not None else None
 except (AttributeError,ValueError): return None

def validate_instrument_provenance(record, *, observed_utc):
 required=("instrument_id","serial_number","calibration_id","calibration_expires_utc","units","sample_rate_hz","timestamp_source","raw_data_sha256")
 missing=[k for k in required if not record.get(k)]
 expiry=_utc(record.get("calibration_expires_utc")); observed=_utc(observed_utc)
 digest=str(record.get("raw_data_sha256",""))
 valid=not missing and bool(record.get("calibrated")) and expiry is not None and observed is not None and expiry>=observed and bool(re.fullmatch(r"[0-9a-fA-F]{64}",digest)) and float(record.get("sample_rate_hz",0) or 0)>0
 return {"provenance_valid":valid,"missing_fields":missing,"calibration_current":bool(expiry and observed and expiry>=observed),"raw_hash_valid":bool(re.fullmatch(r"[0-9a-fA-F]{64}",digest)),"measurement_authorized":valid,"measured_values":None if not valid else "requires separate acquired sample payload"}

def validate_clock_sync(samples, *, max_abs_offset_ms=50.0, max_uncertainty_ms=10.0):
 if len(samples)<2:return {"clock_valid":False,"reason":"at least two sync observations required","drift_ppm":None}
 offsets=[]; mono=[]; parsed=[]
 for s in samples:
  t=_utc(s.get("utc"))
  if t is None:return {"clock_valid":False,"reason":"UTC timestamp must include timezone","drift_ppm":None}
  off=float(s["offset_ms"]); unc=float(s["uncertainty_ms"]); m=int(s["monotonic_ns"])
  if unc<0:return {"clock_valid":False,"reason":"negative uncertainty","drift_ppm":None}
  offsets.append(off); mono.append(m); parsed.append(t)
 ordered=all(b>a for a,b in zip(mono,mono[1:]))
 utc_ordered=all(b>a for a,b in zip(parsed,parsed[1:]))
 span=(mono[-1]-mono[0])/1e9
 drift=((offsets[-1]-offsets[0])/span*1000) if span>0 else None
 valid=ordered and utc_ordered and max(abs(x) for x in offsets)<=max_abs_offset_ms and max(float(s["uncertainty_ms"]) for s in samples)<=max_uncertainty_ms and drift is not None
 return {"clock_valid":valid,"monotonic_ordered":ordered,"utc_ordered":utc_ordered,"max_abs_offset_ms":max(abs(x) for x in offsets),"max_uncertainty_ms":max(float(s["uncertainty_ms"]) for s in samples),"drift_ppm":drift,"measurement_authorized":valid,"note":"synthetic or supplied sync observations only; does not prove hardware clock accuracy"}


def clock_holdover_seconds(*, current_offset_ms, drift_ppm, uncertainty_ms, max_abs_offset_ms=50.0):
    """Conservative linear holdover bound; model only, not oscillator test."""
    margin=max_abs_offset_ms-abs(current_offset_ms)-uncertainty_ms
    if margin<0 or drift_ppm<0 or uncertainty_ms<0:
        raise ValueError("invalid clock holdover inputs")
    if drift_ppm==0:return {"holdover_seconds":None,"bounded":False,"note":"zero drift estimate cannot establish a finite holdover limit"}
    return {"holdover_seconds":margin/(drift_ppm/1000.0),"bounded":True,"measured":False}


def propagate_power_uncertainty(*, volts, amps, voltage_std, current_std, correlation=0.0):
    """First-order V*I uncertainty propagation; supplied data remain unverified."""
    if min(volts, amps, voltage_std, current_std) < 0 or abs(correlation)>1:
        raise ValueError("invalid measurement or correlation")
    variance=(amps*voltage_std)**2+(volts*current_std)**2+2*volts*amps*correlation*voltage_std*current_std
    if variance < -1e-15:raise ValueError("uncertainty covariance is not positive semidefinite")
    return {"power_w":volts*amps,"power_std_w":variance**0.5,"measured":False,"note":"propagated from caller-supplied values; instrument provenance required for measurement claim"}


def reconcile_token_counts(*, provider_tokens, tokenizer_tokens, stream_tokens, provider_timestamp_utc, stream_timestamp_utc, max_skew_ms=1000.0):
    """Compare three token counters and their UTC event timestamps."""
    counts=(provider_tokens,tokenizer_tokens,stream_tokens)
    if any(not isinstance(x,int) or x<0 for x in counts):raise ValueError("token counts must be nonnegative integers")
    a=_utc(provider_timestamp_utc);b=_utc(stream_timestamp_utc)
    if a is None or b is None:raise ValueError("timestamps must be timezone-aware UTC")
    skew=abs((a-b).total_seconds()*1000)
    return {"counts_match":len(set(counts))==1,"provider_token_delta":provider_tokens-stream_tokens,"tokenizer_token_delta":tokenizer_tokens-stream_tokens,"timestamp_skew_ms":skew,"timestamps_aligned":skew<=max_skew_ms,"reconciled":len(set(counts))==1 and skew<=max_skew_ms,"measured":False,"note":"count reconciliation only; tokenizer identity and raw stream provenance must be retained"}


def assess_idle_baseline(samples_watts, *, max_relative_drift=0.05, mad_multiplier=4.0):
    """Robust stability screen for idle samples; not a wall-meter measurement."""
    values=[float(x) for x in samples_watts]
    if len(values)<4 or any(x<0 for x in values):raise ValueError("need at least four nonnegative samples")
    center=median(values);mad=median([abs(x-center) for x in values])
    scale=1.4826*mad
    accepted=[x for x in values if (abs(x-center)<=mad_multiplier*scale if scale>0 else x==center)]
    if len(accepted)<4: return {"stable":False,"baseline_w":None,"rejected":len(values)-len(accepted),"relative_drift":None,"measured":False}
    mid=len(accepted)//2;first=median(accepted[:mid]);second=median(accepted[mid:]);base=median(accepted)
    drift=abs(second-first)/max(abs(base),1e-12)
    return {"stable":drift<=max_relative_drift,"baseline_w":base if drift<=max_relative_drift else None,"rejected":len(values)-len(accepted),"relative_drift":drift,"measured":False,"note":"synthetic or caller-supplied series; calibrated meter provenance required"}
