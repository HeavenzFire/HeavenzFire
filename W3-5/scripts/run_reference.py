"""Deterministic synthetic/reference evaluation. No instrument or hardware access."""
import hashlib, json, sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from w35_accounting import EnergyLedger, adjudicate
from w35_events import append_event

fixture=json.loads((root/"fixtures/synthetic_cases.json").read_text())
results=[]
for c in fixture["cases"]:
    i,o=c["inputs_wh"],c["outputs_wh"]
    ledger=EnergyLedger(
      electrical_in_wh=i.get("electrical",0), thermal_in_wh=i.get("thermal",0),
      optical_in_wh=i.get("optical",0), rf_in_wh=i.get("rf",0),
      mechanical_in_wh=i.get("mechanical",0), chemical_in_wh=i.get("chemical",0),
      stored_energy_decrease_wh=i.get("stored_energy_decrease",0),
      electrical_out_wh=o.get("electrical",0), thermal_out_wh=o.get("thermal",0),
      mechanical_out_wh=o.get("mechanical",0),
      stored_energy_increase_wh=o.get("stored_energy_increase",0),
      boundary_complete=c.get("boundary_complete",True))
    d=adjudicate(ledger,c["standard_uncertainty_wh"],2)
    results.append({"case":c["id"],"input_wh":ledger.input_wh,"output_wh":ledger.output_wh,
      **d,"expected":c["expected"],"match":d["status"]==c["expected"],
      "data_kind":fixture["data_kind"]})
payload=json.dumps(results,sort_keys=True,indent=2).encode()
out=root/"EVIDENCE"; out.mkdir(exist_ok=True)
(out/"reference-results.json").write_bytes(payload)
digest=hashlib.sha256(payload).hexdigest()
(out/"reference-results.sha256").write_text(digest+"  reference-results.json\n")
event={"schema":"heavenzfire.event.v1","event_id":"W35-SYNTH-REFERENCE-001",
 "event_type":"experiment.adjudicated","timestamp_utc":"2026-12-14T22:00:00Z",
 "experiment_id":"W35-SYNTH-REFERENCE-001","producer":{"worker":"W3-5","agent_id":"GPT","scale":"cell"},
 "evidence":{"raw_data_hash":"sha256:"+digest,"data_kind":fixture["data_kind"],
             "analysis_artifact":"EVIDENCE/reference-results.json"},
 "adjudication":{"status":"SYNTHETIC_TEST_ONLY","physical_validation":False}}
append_event(out/"events.jsonl",event)
print(json.dumps({"case_count":len(results),"all_expected_match":all(x["match"] for x in results),
                  "results":results,"sha256":digest},indent=2))
if not all(x["match"] for x in results): raise SystemExit(1)
