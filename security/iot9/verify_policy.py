"""Offline-only validators. No sockets, DNS, HTTP, subprocesses, or firewall mutations."""
import json
import re
from pathlib import Path

POLICY_PATH = Path(__file__).with_name("network-policy.json")
SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
PROTOCOLS = {"tcp", "udp"}


def validate_policy(policy):
    errors = []
    for field in ("default_action", "inbound_default", "inter_zone_default",
                  "outbound_default", "wan_egress"):
        if policy.get(field) != "deny":
            errors.append(field + " must be deny")
    if policy.get("wildcard_destinations") is not False:
        errors.append("wildcard_destinations must be false")

    zones = policy.get("zones")
    if not isinstance(zones, list) or not zones:
        errors.append("zones must be a non-empty list")
        zone_ids = set()
    else:
        zone_ids = {z.get("id") for z in zones if isinstance(z, dict)}
        if len(zone_ids) != len(zones) or None in zone_ids:
            errors.append("zone IDs must be present and unique")

    flows = policy.get("allowed_flows", [])
    if not isinstance(flows, list):
        errors.append("allowed_flows must be a list")
        flows = []
    required = {"source_zone", "destination_zone", "protocol", "destination_port",
                "transport_security", "purpose", "owner_approved", "expires"}
    for i, flow in enumerate(flows):
        prefix = "allowed_flows[" + str(i) + "]"
        if not isinstance(flow, dict):
            errors.append(prefix + " must be an object")
            continue
        if set(flow) != required:
            errors.append(prefix + " must contain exactly the required fields")
            continue
        if flow["source_zone"] not in zone_ids or flow["destination_zone"] not in zone_ids:
            errors.append(prefix + " references an unknown zone")
        if flow["source_zone"] == flow["destination_zone"]:
            errors.append(prefix + " must cross a zone boundary")
        if flow["protocol"] not in PROTOCOLS:
            errors.append(prefix + " protocol must be tcp or udp")
        port = flow["destination_port"]
        if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
            errors.append(prefix + " destination_port must be one exact port")
        if flow["transport_security"] not in {"tls", "dtls", "authenticated_local"}:
            errors.append(prefix + " requires authenticated transport")
        if not isinstance(flow["purpose"], str) or not flow["purpose"].strip():
            errors.append(prefix + " requires purpose")
        if flow["owner_approved"] is not True:
            errors.append(prefix + " requires explicit owner approval")
        if not isinstance(flow["expires"], str) or not flow["expires"].strip():
            errors.append(prefix + " requires review/expiry date")
        if any(k in flow for k in ("destination", "destination_ip", "cidr", "host", "hostname")):
            errors.append(prefix + " must not embed destination addresses")
    return errors


def validate_firmware_manifest(manifest):
    errors = []
    required = {"asset_alias", "vendor", "product", "hardware_revision", "version",
                "sha256", "provenance", "signature", "rollback", "audit_status"}
    if not isinstance(manifest, dict) or set(manifest) != required:
        return ["manifest must contain exactly the required fields"]
    if not isinstance(manifest["sha256"], str) or not SHA256_RE.fullmatch(manifest["sha256"]):
        errors.append("sha256 must be 64 hexadecimal characters")

    provenance = manifest["provenance"]
    pfields = {"source_type", "source_reference", "independently_confirmed"}
    if not isinstance(provenance, dict) or set(provenance) != pfields:
        errors.append("provenance fields invalid")
    else:
        if provenance["source_type"] not in {"vendor_official", "owner_archive"}:
            errors.append("provenance source_type invalid")
        if not isinstance(provenance["source_reference"], str) or not provenance["source_reference"].strip():
            errors.append("provenance source_reference missing")
        if provenance["independently_confirmed"] is not True:
            errors.append("provenance must be independently confirmed")

    signature = manifest["signature"]
    sfields = {"algorithm", "key_fingerprint", "verification_result", "verifier"}
    if not isinstance(signature, dict) or set(signature) != sfields:
        errors.append("signature fields invalid")
    else:
        if signature["verification_result"] != "verified":
            errors.append("firmware signature is not verified")
        for key in ("algorithm", "key_fingerprint", "verifier"):
            if not isinstance(signature[key], str) or not signature[key].strip():
                errors.append("signature " + key + " missing")

    rollback = manifest["rollback"]
    rfields = {"protection_supported", "minimum_version", "verified"}
    if not isinstance(rollback, dict) or set(rollback) != rfields:
        errors.append("rollback fields invalid")
    else:
        if rollback["protection_supported"] is not True or rollback["verified"] is not True:
            errors.append("rollback protection must be supported and verified")

    if manifest["audit_status"] not in {"pending", "approved_for_owner_review", "quarantined", "rejected"}:
        errors.append("audit_status invalid")
    if manifest["audit_status"] == "approved_for_owner_review" and errors:
        errors.append("cannot approve a manifest with validation errors")
    return errors


def main():
    try:
        policy = json.loads(POLICY_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print("POLICY_LOAD_FAIL:", exc)
        return 2
    errors = validate_policy(policy)
    if errors:
        for error in errors:
            print("FAIL:", error)
        return 1
    print("IOT9_POLICY_STATIC_CHECK: PASS")
    print("zones=" + str(len(policy["zones"])) + " allowed_flows=" + str(len(policy["allowed_flows"])))
    print("egress=DENY (declarative only; runtime enforcement NOT verified)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
