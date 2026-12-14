# HeavenzFire Local Private NVR — IOT-19

## Status and boundary
This is a policy-core prototype, not a deployed recorder. It contains no camera discovery, live stream ingest, web UI, cloud relay, mobile app, analytics, or production key-management service. A local RTSP/ONVIF adapter must call these policy gates before opening a stream.

## Non-negotiable defaults
- Every camera must identify the configured owner; foreign cameras fail closed.
- Recording is denied unless current explicit consent matches camera and declared subject scope. Consent must be revocable and auditable.
- Facial recognition, face embeddings, identity matching, and biometric identification of other people are prohibited.
- Default retention is 7 days; configurable 1–365 days. Retention manager prunes expired regular files only under a dedicated root and does not follow symlinks.
- Stream URLs must use RTSP/RTSPS and literal private LAN IPs; URL-embedded credentials and public hosts are rejected.
- Egress helper is default-deny; only explicitly listed private camera IPs pass. DNS names and all other destinations are denied. This helper is not a firewall.
- Audit logs contain minimal metadata only; never log stream URLs, credentials, names, or image content.

## Required deployment controls before real cameras
1. Dedicated VLAN/isolated host. Apply OS firewall default DROP for inbound/outbound; permit only established local management and approved camera LAN destinations/ports. Deny WAN, public DNS, UPnP, NAT traversal, cloud relays, and unsolicited inbound. Verify with packet capture and firewall counters; application policy alone cannot enforce egress denial.
2. Store recordings on an encrypted volume with keys protected outside the repository. Never commit keys. Set encryption-at-rest confirmation only after verifying encryption and restore.
3. Store camera credentials in OS secret storage, never in URLs/source. Disable camera vendor cloud/P2P features and telemetry where possible.
4. Give notice and obtain consent from people whose areas are recorded, including household members, workers, visitors, and tenants as applicable. Avoid private spaces and unnecessary public capture; obtain local legal review.
5. Enforce MFA where supported, least privilege, local-only playback, encrypted transport, signed updates, and tested backups.
6. Test deletion across primary storage and backups; legal holds need documented authority and bounded expiry.

## Example
Use Camera, Consent, ConsentLedger, and NvrPolicy from iot.nvr. This authorizes only the supplied scope; it does not identify people or establish consent on anyone's behalf. A real adapter must never infer consent from presence or motion.

## Tests
From repository root run: python -m unittest iot.nvr.tests.test_core -v. Tests use synthetic metadata and temporary files only. They do not prove firewall enforcement, camera interoperability, encryption, legal compliance, or hardware operation.
