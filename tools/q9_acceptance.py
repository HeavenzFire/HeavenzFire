"""Q9 local-only acceptance probe for desktop and IoT."""
import json, os, urllib.error, urllib.request, ipaddress
from dataclasses import asdict, dataclass
from urllib.parse import urlparse

DEFAULT_ENDPOINTS = {
 "unified_field": "http://127.0.0.1:8765/health",
 "peerlink": "http://127.0.0.1:18990/health",
 "orchestrator": "http://127.0.0.1:18797/health",
 "ollama": "http://127.0.0.1:11434/api/tags",
}

@dataclass
class Check:
 name: str
 status: str
 detail: str

class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self, req, fp, code, msg, headers, newurl):
  return None

def is_loopback_url(url):
 parsed = urlparse(url)
 if parsed.scheme not in ("http", "https") or not parsed.hostname:
  return False
 try:
  # Literal IP only: no DNS lookup, rebinding window, or hostname ambiguity.
  return ipaddress.ip_address(parsed.hostname).is_loopback
 except ValueError:
  return False

def probe(url, timeout=1.5):
 if not is_loopback_url(url):
  return Check(url, "BLOCKED", "non-literal-loopback endpoint rejected; no request sent")
 try:
  req = urllib.request.Request(url, headers={"Accept": "application/json"})
  opener = urllib.request.build_opener(NoRedirect)
  with opener.open(req, timeout=timeout) as response:
   return Check(url, "PASS" if 200 <= response.status < 300 else "FAIL", "HTTP %s" % response.status)
 except (urllib.error.URLError, TimeoutError, OSError) as exc:
  return Check(url, "BLOCKED", "local endpoint unavailable or redirect blocked: %s: %s" % (type(exc).__name__, exc))

def collect():
 endpoints = {k: os.environ.get("HF_Q9_" + k.upper() + "_URL", v) for k, v in DEFAULT_ENDPOINTS.items()}
 checks = [probe(url) for url in endpoints.values()]
 facts = {
  "device_owner_confirmation": os.environ.get("HF_Q9_DEVICE_OWNER_CONFIRMED", "UNKNOWN"),
  "hardware_inventory": os.environ.get("HF_Q9_HARDWARE_INVENTORY", "UNKNOWN"),
  "ollama_model_inventory": os.environ.get("HF_Q9_OLLAMA_MODELS", "UNKNOWN"),
  "firewall_egress_policy": os.environ.get("HF_Q9_EGRESS_POLICY", "UNKNOWN"),
  "telemetry_policy": os.environ.get("HF_Q9_TELEMETRY_POLICY", "UNKNOWN"),
  "offline_test_evidence": os.environ.get("HF_Q9_OFFLINE_EVIDENCE", "NOT_RUN"),
  "online_sync_evidence": os.environ.get("HF_Q9_ONLINE_SYNC_EVIDENCE", "NOT_RUN"),
 }
 blockers = [c.name + ": " + c.detail for c in checks if c.status != "PASS"]
 blockers += [k + ": evidence missing (" + v + ")" for k, v in facts.items() if v in ("UNKNOWN", "NOT_RUN", "")]
 return {"schema":"heavenzfire.q9.acceptance.v1","scope":"literal-loopback-only; operator-owned devices only",
         "quota_free_claim":"NOT_ESTABLISHED","checks":[asdict(c) for c in checks],
         "facts":facts,"blockers":blockers,"overall":"PASS" if not blockers else "BLOCKED"}

if __name__ == "__main__":
 print(json.dumps(collect(), indent=2, sort_keys=True))