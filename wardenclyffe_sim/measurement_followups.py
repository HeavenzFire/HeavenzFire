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

_LEAP_DATES={"1972-06-30","1972-12-31","1973-12-31","1974-12-31","1975-12-31","1976-12-31","1977-12-31","1978-12-31","1979-12-31","1981-06-30","1982-06-30","1983-06-30","1985-06-30","1987-12-31","1989-12-31","1990-12-31","1992-06-30","1993-06-30","1994-06-30","1995-12-31","1997-06-30","1998-12-31","2005-12-31","2008-12-31","2012-06-30","2015-06-30","2016-12-31"}
def _utc_seconds(value):
    from datetime import datetime, timedelta, timezone
    if not isinstance(value,str): raise ValueError("UTC timestamp required")
    if value[17:19]=="60":
        if value[:10] not in _LEAP_DATES or not value.endswith("Z"): raise ValueError("unrecognized leap-second notation")
        prior=datetime.fromisoformat(value[:17]+"59+00:00")
        return prior.timestamp()+1.5
    parsed=datetime.fromisoformat(value.replace("Z","+00:00"))
    if parsed.tzinfo is None: raise ValueError("timezone offset required")
    return parsed.timestamp()
def validate_utc_rollover(samples, *, max_wall_mono_error_ms=1000.0):
    if len(samples)<2:return {"valid":False,"reason":"two observations required","leap_seconds":0}
    wall=[];mono=[]
    try:
        for s in samples:
            wall.append(_utc_seconds(s["utc"]));mono.append(int(s["monotonic_ns"])/1e9)
    except (ValueError,KeyError,TypeError) as exc:
        return {"valid":False,"reason":str(exc),"leap_seconds":0}
    wd=[b-a for a,b in zip(wall,wall[1:])];md=[b-a for a,b in zip(mono,mono[1:])]
    err=[abs(a-b)*1000 for a,b in zip(wd,md)]
    return {"valid":all(x>0 for x in wd+md) and max(err)<=max_wall_mono_error_ms,
            "leap_seconds":sum(":60" in s["utc"] for s in samples),
            "max_wall_monotonic_error_ms":max(err),"measured":False}




import base64
from datetime import datetime, timezone

def validate_meter_acquisition(record, *, now_utc=None):
    """Validate one meter sample envelope; does not connect to or query hardware."""
    required=("schema_version","instrument_id","calibration_id","calibration_valid_until_utc",
             "raw_payload_b64","raw_payload_sha256","acquired_utc","monotonic_ns",
             "voltage","voltage_unit","current","current_unit")
    missing=[k for k in required if k not in record]
    if missing:return {"valid":False,"reason":"missing_fields","missing":missing,"measured":False}
    if record["schema_version"]!=1:return {"valid":False,"reason":"unsupported_schema_version","measured":False}
    if not all(isinstance(record[k],str) and record[k].strip() for k in ("instrument_id","calibration_id")):
        return {"valid":False,"reason":"instrument_and_calibration_ids_required","measured":False}
    try:
        acquired=datetime.fromisoformat(record["acquired_utc"].replace("Z","+00:00"))
        expiry=datetime.fromisoformat(record["calibration_valid_until_utc"].replace("Z","+00:00"))
        now=now_utc or datetime.now(timezone.utc)
        if acquired.tzinfo is None or expiry.tzinfo is None or now.tzinfo is None:raise ValueError("timezone required")
        payload=base64.b64decode(record["raw_payload_b64"],validate=True)
        if int(record["monotonic_ns"])<0:raise ValueError("negative monotonic timestamp")
        v=convert_electrical_units(record["voltage"],source_unit=record["voltage_unit"],target_unit="V")
        a=convert_electrical_units(record["current"],source_unit=record["current_unit"],target_unit="A")
    except (ValueError,TypeError,KeyError) as exc:
        return {"valid":False,"reason":"invalid_field","detail":str(exc),"measured":False}
    digest=hashlib.sha256(payload).hexdigest()
    if not hmac.compare_digest(digest,str(record["raw_payload_sha256"])):
        return {"valid":False,"reason":"raw_payload_digest_mismatch","measured":False}
    if expiry < acquired or expiry < now:
        return {"valid":False,"reason":"calibration_expired","measured":False}
    return {"valid":True,"instrument_id":record["instrument_id"],"calibration_id":record["calibration_id"],
            "raw_payload_sha256":digest,"acquired_utc":acquired.astimezone(timezone.utc).isoformat(),
            "monotonic_ns":int(record["monotonic_ns"]),"voltage_v":v,"current_a":a,
            "power_w":v*a,"measured":False}

def replay_meter_records(records, *, now_utc=None):
    """Deterministic fixture replay with duplicate acquisition-key rejection."""
    out=[];seen=set();previous={}
    for record in records:
        result=validate_meter_acquisition(record,now_utc=now_utc)
        if not result["valid"]:out.append(result);continue
        key=(result["instrument_id"],result["monotonic_ns"])
        if key in seen:
            out.append({"valid":False,"reason":"duplicate_acquisition_key","measured":False});continue
        last=previous.get(result["instrument_id"])
        if last is not None and result["monotonic_ns"]<=last:
            out.append({"valid":False,"reason":"non_monotonic_instrument_sequence","measured":False});continue
        seen.add(key);previous[result["instrument_id"]]=result["monotonic_ns"];out.append(result)
    return {"records":out,"accepted":sum(x.get("valid",False) for x in out),
            "rejected":sum(not x.get("valid",False) for x in out),"measured":False}

def verify_meter_replay_fixture(payload_b64, expected_sha256, *, expected_length=None):
    try: raw=base64.b64decode(payload_b64,validate=True)
    except (ValueError,TypeError): return {"valid":False,"reason":"invalid_base64","measured":False}
    digest=hashlib.sha256(raw).hexdigest()
    valid=hmac.compare_digest(digest,str(expected_sha256))
    if expected_length is not None: valid=valid and len(raw)==int(expected_length)
    return {"valid":valid,"payload_sha256":digest,"payload_length":len(raw),
            "reason":None if valid else "payload_integrity_mismatch","measured":False}

def validate_calibration_certificate(certificate, *, acquired_utc):
    required=("certificate_id","issuer","instrument_id","valid_from_utc","valid_until_utc","certificate_sha256")
    if any(k not in certificate for k in required):
        return {"valid":False,"reason":"missing_certificate_fields","measured":False}
    try:
        acquired=datetime.fromisoformat(acquired_utc.replace("Z","+00:00"))
        start=datetime.fromisoformat(certificate["valid_from_utc"].replace("Z","+00:00"))
        end=datetime.fromisoformat(certificate["valid_until_utc"].replace("Z","+00:00"))
        if not all(x.tzinfo is not None for x in (acquired,start,end)):raise ValueError("timezone required")
    except (ValueError,TypeError,AttributeError) as exc:
        return {"valid":False,"reason":"invalid_certificate_time","detail":str(exc),"measured":False}
    digest=str(certificate["certificate_sha256"])
    if len(digest)!=64 or any(c not in "0123456789abcdef" for c in digest.lower()):
        return {"valid":False,"reason":"invalid_certificate_digest","measured":False}
    valid=start<=acquired<=end
    return {"valid":valid,"reason":None if valid else "certificate_outside_validity_window",
            "certificate_id":certificate["certificate_id"],"issuer":certificate["issuer"],
            "instrument_id":certificate["instrument_id"],"measured":False}

def validate_meter_clock_quality(record, *, max_offset_ms=100.0, max_uncertainty_ms=25.0):
    try:
        offset=float(record["clock_offset_ms"]);uncertainty=float(record["clock_uncertainty_ms"])
        stamp=datetime.fromisoformat(record["acquired_utc"].replace("Z","+00:00"))
        mono=int(record["monotonic_ns"])
    except (KeyError,ValueError,TypeError,AttributeError) as exc:
        return {"valid":False,"reason":"invalid_clock_metadata","detail":str(exc),"measured":False}
    if stamp.tzinfo is None or mono<0 or uncertainty<0:
        return {"valid":False,"reason":"invalid_clock_metadata","measured":False}
    valid=abs(offset)<=max_offset_ms and uncertainty<=max_uncertainty_ms
    return {"valid":valid,"reason":None if valid else "clock_quality_out_of_bounds",
            "absolute_offset_ms":abs(offset),"uncertainty_ms":uncertainty,"measured":False}

def normalize_meter_schema(record):
    """Normalize supported v1/v2 envelope fields without inventing absent readings."""
    version=record.get("schema_version")
    if version==1:return {"supported":True,"schema_version":1,"record":dict(record),"measured":False}
    if version==2:
        migrated=dict(record)
        if "sample_time_utc" in migrated and "acquired_utc" not in migrated:
            migrated["acquired_utc"]=migrated.pop("sample_time_utc")
        if "monotonic_clock_ns" in migrated and "monotonic_ns" not in migrated:
            migrated["monotonic_ns"]=migrated.pop("monotonic_clock_ns")
        migrated["schema_version"]=1
        return {"supported":True,"schema_version":2,"record":migrated,"measured":False}
    return {"supported":False,"reason":"unsupported_schema_version","schema_version":version,"measured":False}
