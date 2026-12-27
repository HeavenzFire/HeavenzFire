"""Low-footprint, instrument-aware AI energy measurement and ablation helpers."""
from __future__ import annotations
def measured_energy(*, watts=None, seconds=None, output_tokens=None, idle_watts=None):
 complete=all(v is not None for v in (watts,seconds,output_tokens))
 if not complete:return {"measured":False,"joules":None,"joules_per_token":None,"reason":"requires calibrated wall watts, elapsed seconds and actual output tokens"}
 if watts<0 or seconds<0 or output_tokens<=0:raise ValueError("invalid measurement")
 joules=watts*seconds; idle_j=max(0.0,idle_watts or 0.0)*seconds
 return {"measured":True,"joules":joules,"joules_per_token":joules/output_tokens,"incremental_joules_over_idle":max(0.0,joules-idle_j)}
def quantization_frontier(records):
 out=[]
 for r in records:
  e=measured_energy(watts=r.get("watts"),seconds=r.get("seconds"),output_tokens=r.get("tokens"),idle_watts=r.get("idle_watts"))
  out.append({"model":r["model"],"quant":r["quant"],"quality":r.get("quality"),"joules_per_token":e["joules_per_token"],"measurement_complete":e["measured"]})
 return out
def route_request(*,task_class,confidence,small_model_quality,minimum_quality=0.9):
 if task_class in {"format","lookup","classification"} and confidence>=0.8:return {"route":"small","escalate":False,"reason":"deterministic_easy_task"}
 if small_model_quality is not None and small_model_quality>=minimum_quality:return {"route":"small","escalate":False,"reason":"quality_gate_passed"}
 return {"route":"large","escalate":True,"reason":"quality_gate_not_passed"}
def sleep_wake_crossover(*,wake_joules,idle_watts,sleep_watts):
 if min(wake_joules,idle_watts,sleep_watts)<0 or sleep_watts>idle_watts:raise ValueError("invalid power or wake-energy values")
 delta=idle_watts-sleep_watts
 return {"break_even_seconds":wake_joules/delta if delta else None,"measured":False,"note":"modelled from supplied inputs; validate with wall meter"}
def harvest_calibration(samples):
 out=[]
 for s in samples:
  v,i=float(s["volts"]),float(s["amps"])
  if v<0 or i<0:raise ValueError("voltage/current must be nonnegative")
  calibrated=bool(s.get("calibrated",False))
  calculated=v*i
  out.append({"source":s["source"],"net_dc_w":calculated if calibrated else None,"calculated_dc_w":calculated,"measured":calibrated})
 all_calibrated=bool(out) and all(x["measured"] for x in out)
 return {"samples":out,"all_calibrated":all_calibrated,"total_net_dc_w":sum(x["net_dc_w"] for x in out) if all_calibrated else None,"note":"measured only when every included sample has calibrated-meter provenance; calculated values from uncalibrated inputs are not measurements"}
