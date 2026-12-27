# Local NVR deployment policy and verification checklist

## Network isolation
- [ ] Dedicated VLAN/host; no port forwarding, UPnP, P2P, vendor cloud, or remote relay.
- [ ] Host firewall default-deny inbound and outbound.
- [ ] Explicit camera LAN IP/port exceptions only; local admin access separately allow-listed.
- [ ] DNS and public IP egress denied; no public resolver fallback.
- [ ] Packet capture during idle, ingest, playback, restart, and update shows no WAN packets.
- [ ] Record firewall ruleset hash, packet summary, and timestamp in evidence.

## Privacy and authorization
- [ ] Zach-owned camera inventory signed off; no third-party camera adoption.
- [ ] Consent scope, grantor, timestamp, expiry, and revocation path documented.
- [ ] Recording disabled when consent is absent, expired, ambiguous, or revoked.
- [ ] No facial recognition, embeddings, person re-identification, or biometric search.
- [ ] Placement avoids private spaces and unnecessary capture of neighbors/public areas.

## Data protection
- [ ] Encrypted volume confirmed and restore tested before recording is enabled.
- [ ] Secrets stored in OS secret manager; no credentials in URLs, logs, or repository.
- [ ] Retention configured and deletion tested across primary storage and backups.
- [ ] Playback/admin restricted to owner-authorized local accounts.
- [ ] Audit logs contain event IDs and timestamps only; access restricted.

## Evidence packet naming
Use evidence/iot-19/<UTC-YYYYMMDDTHHMMSSZ>/ with manifest.json (repo, branch, commit, operator, scope, hashes), unit-tests.txt, egress-firewall.txt, packet-capture-summary.txt, retention-drill.txt, consent-drill.txt, encryption-verification.txt, and hardware-validation.txt.

Never commit recordings, images of people, face templates, credentials, private addresses, or raw packet payloads. Current branch evidence is synthetic test source only; deployment checks remain unverified until run on the isolated host.
