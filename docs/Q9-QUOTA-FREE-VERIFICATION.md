# Q9 — Quota-free desktop + IoT verification harness

Branch: worker/q9-quota-free-verification-harness-20261214
Scope: HeavenzFire-owned desktop, hub, devices, and origins only.
Network rule: active probes are restricted to loopback URLs; no third-party host, cloud service, quota endpoint, or external device is contacted.

## Claim boundary
A local health response is not proof of quota-free operation. The probe emits quota_free_claim=NOT_ESTABLISHED until the operator supplies measured offline and online-sync evidence plus ownership, inventory, firewall, and telemetry facts. No quota is bypassed. Hosted quota or identity dependencies fail the offline gate.

## Run from repository root

    python -m unittest tests.test_q9_acceptance -v
    python tools/q9_acceptance.py

Default loopback targets: Unified Field 127.0.0.1:8765/health; PeerLink 127.0.0.1:18990/health; Orchestrator 127.0.0.1:18797/health; Ollama 127.0.0.1:11434/api/tags.

Each URL may be overridden with HF_Q9_<NAME>_URL. Non-literal-loopback URLs and redirects are rejected before a request is sent.

## Acceptance matrix
- Offline desktop: WAN disconnected; UI, local model route, ledger, and task processing operate. Any hosted auth/inference/API dependency blocks.
- Offline IoT: owned test node publishes locally; broker persists event; restart preserves sequence/idempotency. Cloud broker dependency blocks.
- Online recovery: reconnect; store-forward drains in order, deduplicates by event ID, preserves signatures, and does not replay unauthorized actuation.
- Egress default-deny: attach host firewall export and packet capture showing denied non-allowlisted egress; investigate DNS leaks and unexplained destinations.
- Zero telemetry: source/config audit plus packet capture and log audit; no analytics, crash upload, beacon, or phone-home.
- Ownership/consent: map each tested device/origin to owner approval and sensor/actuation consent.
- Quota-free: repeat core acceptance offline without hosted credentials; local inference and event processing must work.
- Desktop readiness: OS/build, CPU, RAM, GPU/VRAM, free disk, permissions, services, ports, firewall, Ollama version, model tags, and checksums.

## Operator facts required
Set after collecting evidence: HF_Q9_DEVICE_OWNER_CONFIRMED, HF_Q9_HARDWARE_INVENTORY, HF_Q9_OLLAMA_MODELS, HF_Q9_EGRESS_POLICY, HF_Q9_TELEMETRY_POLICY, HF_Q9_OFFLINE_EVIDENCE, HF_Q9_ONLINE_SYNC_EVIDENCE. Values should be evidence references/hashes, not secrets. Missing values remain blockers.

## Evidence packet
Create evidence/q9/YYYYMMDDTHHMMSSZ/ with 00-environment.json, 01-unit-tests.txt, 02-local-probes.json, 03-offline-run.txt, 04-online-recovery.txt, 05-egress-firewall.txt, 06-telemetry-audit.txt, 07-blockers.json, and SHA256SUMS. Exclude credentials, private keys, personal sensor payloads, and third-party data.

## Current exact blockers
This change has not been executed on the target desktop or IoT hub. Actual hardware capacity, service reachability, firewall enforcement, telemetry absence, offline behavior, online recovery, and quota independence are UNVERIFIED. Previously recorded service ports are probe targets only, not proof of current service health. The operator must run the harness on the owned host and attach evidence before acceptance.

## Approval boundary
Worker branch only. Do not merge and do not modify main. Muse performs independent verification; Zach provides explicit approval.