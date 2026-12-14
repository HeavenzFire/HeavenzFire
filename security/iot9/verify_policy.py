"""Offline-only validators. No sockets, DNS, HTTP, subprocesses, or firewall mutations."""
import json
import re
from pathlib import Path

POLICY_PATH = Path(__file__).with_name("network-policy.json")
SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
PROTOCOLS = {"tcp", "udp"}
TRANSPORTS = {"tls", "dtls", "authenticated_local"}


def validate_policy(policy):
    if not isinstance(policy, dict):
        return ["policy must be a JSON object"]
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
        raw_ids = [z.get("id") for z in zones if isinstance(z, dict)]
        if len(raw_ids) != len(zones) or any(not isinstance(z, str) or not z for z in raw_ids):
            errors.append("zone IDs must be non-empty strings")
            zone_ids = set()
        else:
            zone_ids = set(raw_ids)
            if len(zone_ids) != len(raw_ids):
                errors.append("zone IDs must be unique")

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
        source, destination = flow["source_zone"], flow["destination_zone"]
        if not isinstance(source, str) or not isinstance(destination, str):
            errors.append(prefix + " zone IDs must be strings")
        elif source not in zone_ids or destination not in zone_ids:
            errors.append(prefix + " references an unknown zone")
        elif source == destination:
            errors.append(prefix + " must cross a zone boundary")
        if not isinstance(flow["protocol"], str) or flow["protocol"] not in PROTOCOLS:
            errors.append(prefix + " protocol must be tcp or udp")
        port = flow["destination_port"]
        if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
            errors.append(prefix + " destination_port must be one exact port")
        transport = flow["transport_security"]
        if not isinstance(transport, str) or transport not in TRANSPORTS:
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
    required = {"asset_alias", "vendor", "product", "hardware_revision", "version",
                "sha256", "provenance", "signature", "rollback", "audit_status"}
    if not isinstance(manifest, dict) or set(manifest) != required:
        return ["manifest must contain exactly the required fields"]
    errors = []
    for field in ("asset_alias", "vendor", "product", "hardware_revision", "version"):
        if not isinstance(manifest[field], str) or not manifest[field].strip():
            errors.append(field + " must be a non-empty string")
    if not isinstance(manifest["sha256"], str) or not SHA256_RE.fullmatch(manifest["sha256"]):
        errors.append("sha256 must be 64 hexadecimal characters")

    provenance = manifest["provenance"]
    pfields = {"source_type", "source_reference", "independently_confirmed"}
    if not isinstance(provenance, dict) or set(provenance) != pfields:
        errors.append("provenance fields invalid")
    else:
        source_type = provenance["source_type"]
        if not isinstance(source_type, str) or source_type not in {"vendor_official", "owner_archive"}:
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
        result = signature["verification_result"]
        if not isinstance(result, str) or result != "verified":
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
        minimum = rollback["minimum_version"]
        if minimum is not None and (not isinstance(minimum, str) or not minimum.strip()):
            errors.append("rollback minimum_version must be a non-empty string or null")

    status = manifest["audit_status"]
    statuses = {"pending", "approved_for_owner_review", "quarantined", "rejected"}
    if not isinstance(status, str) or status not in statuses:
        errors.append("audit_status invalid")
    if status == "approved_for_owner_review" and errors:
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
