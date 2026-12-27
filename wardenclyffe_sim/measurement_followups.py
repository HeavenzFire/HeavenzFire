"""Synthetic measurement-integrity extensions; never imply physical acquisition."""
from __future__ import annotations
import hashlib, hmac, json, math, random
from datetime import datetime, timezone
from statistics import median

def canonical_json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def sign_provenance_bundle(bundle, *, key):
    if not isinstance(key, bytes) or len(key) < 16:
        raise ValueError("signing key must be at least 16 bytes")
    payload = canonical_json(bundle)
    return {"algorithm":"HMAC-SHA256","payload_sha256":hashlib.sha256(payload).hexdigest(),
            "signature":hmac.new(key,payload,hashlib.sha256).hexdigest(),"measured":False}

def verify_provenance_bundle(bundle, signature_record, *, key):
    expected=sign_provenance_bundle(bundle,key=key)
    return {"valid":hmac.compare_digest(expected["signature"],str(signature_record.get("signature",""))) and
            hmac.compare_digest(expected["payload_sha256"],str(signature_record.get("payload_sha256",""))) and
            signature_record.get("algorithm")=="HMAC-SHA256",
            "payload_sha256":expected["payload_sha256"],"measured":False}

def validate_utc_timeline(samples, *, max_wall_mono_error_ms=1000.0):
    if len(samples)<2: return {"valid":False,"reason":"two observations required"}
    wall=[]; mono=[]
    for item in samples:
        stamp=datetime.fromisoformat(item["utc"].replace("Z","+00:00"))
        if stamp.tzinfo is None: return {"valid":False,"reason":"timezone required"}
        wall.append(stamp.timestamp()); mono.append(int(item["monotonic_ns"])/1e9)
    wd=[b-a for a,b in zip(wall,wall[1:])]; md=[b-a for a,b in zip(mono,mono[1:])]
    errors=[abs((a-b)*1000) for a,b in zip(wd,md)]
    return {"valid":all(x>0 for x in wd+md) and max(errors)<=max_wall_mono_error_ms,
            "max_wall_monotonic_error_ms":max(errors),"measured":False}

def monte_carlo_power_uncertainty(*, volts, amps, voltage_std, current_std, correlation=0.0, draws=20000, seed=17):
    if min(volts,amps,voltage_std,current_std)<0 or abs(correlation)>1 or draws<1000:
        raise ValueError("invalid Monte Carlo inputs")
    rng=random.Random(seed); samples=[]
    for _ in range(draws):
        z1=rng.gauss(0,1); z2=rng.gauss(0,1)
        v=max(0.0,volts+voltage_std*z1)
        i=max(0.0,amps+current_std*(correlation*z1+math.sqrt(max(0,1-correlation**2))*z2))
        samples.append(v*i)
    mean=sum(samples)/draws
    sd=math.sqrt(sum((x-mean)**2 for x in samples)/(draws-1))
    first=math.sqrt((amps*voltage_std)**2+(volts*current_std)**2+2*volts*amps*correlation*voltage_std*current_std)
    return {"draws":draws,"seed":seed,"monte_carlo_mean_w":mean,"monte_carlo_std_w":sd,
            "first_order_std_w":first,"relative_std_difference":abs(sd-first)/max(first,1e-15),"measured":False}

def select_idle_windows(samples, *, window_sizes=(8,16,32), max_relative_spread=0.05):
    values=[float(x) for x in samples]
    if any(x<0 for x in values) or not values: raise ValueError("nonnegative samples required")
    out=[]
    for size in window_sizes:
        if size<4 or len(values)<size: continue
        estimates=[median(values[i:i+size]) for i in range(0,len(values)-size+1,size)]
        center=median(estimates); spread=(max(estimates)-min(estimates))/max(abs(center),1e-12)
        out.append({"window_size":size,"window_count":len(estimates),"median_w":center,
                    "relative_spread":spread,"stable":spread<=max_relative_spread})
    return {"windows":out,"selected_window_size":next((x["window_size"] for x in out if x["stable"]),None),
            "measured":False}

def convert_electrical_units(value, *, source_unit, target_unit):
    factors={"V":1.0,"mV":1e-3,"A":1.0,"mA":1e-3,"W":1.0,"mW":1e-3}
    dimension={"V":"voltage","mV":"voltage","A":"current","mA":"current","W":"power","mW":"power"}
    if source_unit not in factors or target_unit not in factors or dimension[source_unit]!=dimension[target_unit]:
        raise ValueError("unit dimension mismatch")
    return float(value)*factors[source_unit]/factors[target_unit]
