"""Evidence-shape validator for reports attributed to another execution instance."""

ALLOWED_STATUSES={
 "verified_in_snapshot","partially_verified_in_snapshot",
 "no_matches_in_inspected_userscript_and_indexed_search",
 "not_corroborated_in_indexed_repository_search","not_supported_by_inspected_snapshot",
 "not_corroborated","not_verifiable_without_mailbox","note_only_not_executed",
 "not_inspected_by_instruction"
}

def validate_other_instance_report_record(record):
    if not isinstance(record,dict) or record.get("attribution",{}).get("source")!="other instance":
        return {"valid":False,"reason":"other_instance_attribution_required"}
    claims=record.get("claims")
    if not isinstance(claims,list) or not claims:
        return {"valid":False,"reason":"claims_required"}
    for index,claim in enumerate(claims):
        if not isinstance(claim,dict) or claim.get("status") not in ALLOWED_STATUSES:
            return {"valid":False,"reason":"invalid_claim_status","claim_index":index}
        refs=claim.get("evidence_refs",[])
        if not isinstance(refs,list):
            return {"valid":False,"reason":"invalid_evidence_reference_list","claim_index":index}
        if claim["status"] in ("verified_in_snapshot","partially_verified_in_snapshot") and not refs:
            return {"valid":False,"reason":"verified_claim_requires_evidence","claim_index":index}
    safeguards=record.get("safeguards",{})
    if safeguards.get("downloads_secrets_inspected") is not False or safeguards.get("credentials_read") is not False:
        return {"valid":False,"reason":"secret_access_boundary_violation"}
    if safeguards.get("credentials_moved") is not False or safeguards.get("credentials_rotated") is not False:
        return {"valid":False,"reason":"credential_action_not_authorized"}
    return {"valid":True,"claim_count":len(claims),
        "verified_in_snapshot":sum(c["status"]=="verified_in_snapshot" for c in claims),
        "unverified_or_limited":sum(c["status"]!="verified_in_snapshot" for c in claims),
        "downloads_secrets_inspected":False,"credential_actions":"none"}
