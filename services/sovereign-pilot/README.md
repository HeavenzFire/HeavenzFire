# Sovereign AI pilot demo and assessment pack

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire — Point, Texas  
**Branch:** `feat/sovereign-pilot-demo-20261220`  
**Status:** draft sales enablement and assessment procedure. No client system is deployed by these files.

## What this is

A 15-minute repository-backed demo script, a one-machine assessment runbook, and a dependency-free checker that rejects unsupported sales claims and missing disclosures.

The offer under consideration is private AI on hardware the office owns, using local models and an office-network-only access boundary; zero telemetry; no per-seat cloud rent; human approval before any send or record change; retained logs; and continued local operation during an internet outage. Those are target pilot requirements. They must be implemented and measured on the agreed machine before being represented as a verified deployment.

## What this is not

- Not a deployed client system, production certification, or proof of measured customer outcomes.
- Not proof that the existing API is local-only. Its initial source supports both local Ollama and hosted-provider adapters.
- Not proof of whole-host zero telemetry, LAN isolation, default-deny egress, or offline operation.
- Not permission to contact prospects, schedule meetings, collect records, access client systems, or begin work.
- Not a binding pilot quote. The $1,500–$2,500 range is drafted and subject to a separate written scope.

Current baseline: zero clients and zero revenue to date. No client data during assessment. Assessment fee: $250 credited toward pilot.

## Main-branch proof pointers

All references below were inspected against `main` at `599e8db4dacc621324edffc2cf7ed2088c014037`. The counts are reported as independently run by Muse; this packet does not rerun or upgrade those results.

| Evidence | Main path | Reported verification | Boundary |
|---|---|---:|---|
| Swarm16 approval/admission state machine | `UnifiedField/AgentHive/online/swarm16.mjs` and `swarm16.test.mjs` | 12/12 | 16 logical roles; deterministic state machine, not 16 live model instances |
| Frankenstein three-seat routing | `UnifiedField/SophiaUnified/core.mjs` and `core.test.mjs` | 16/16 | Dry-run packet and deterministic routing; seat identity/live services not authenticated |
| Permanent Ethernet safeguards | `infrastructure/permanent-ethernet/` | 8/8 | Safeguard tests only; TUF host state not measured, and default-deny egress is design-only |
| Unified Field online evidence boundary | `UnifiedField/UNIFIED-FIELD-ONLINE.md` | Documentation | Separates repository artifacts from local runtime and integration claims |
| API foundation | `services/heavenzfire-api/README.md`, `server.cjs`, `package.json` | No API test count asserted in this packet | Initial service; local Ollama and hosted-provider adapters both exist; not production-deployed |

Useful source pages:
- [Swarm16 implementation](https://github.com/HeavenzFire/HeavenzFire/blob/main/UnifiedField/AgentHive/online/swarm16.mjs)
- [Swarm16 tests](https://github.com/HeavenzFire/HeavenzFire/blob/main/UnifiedField/AgentHive/online/swarm16.test.mjs)
- [SophiaUnified core](https://github.com/HeavenzFire/HeavenzFire/blob/main/UnifiedField/SophiaUnified/core.mjs)
- [SophiaUnified tests](https://github.com/HeavenzFire/HeavenzFire/blob/main/UnifiedField/SophiaUnified/core.test.mjs)
- [Unified Field evidence boundary](https://github.com/HeavenzFire/HeavenzFire/blob/main/UnifiedField/UNIFIED-FIELD-ONLINE.md)
- [API foundation and limitations](https://github.com/HeavenzFire/HeavenzFire/blob/main/services/heavenzfire-api/README.md)
- [Permanent Ethernet verification packet](https://github.com/HeavenzFire/HeavenzFire/blob/main/infrastructure/permanent-ethernet/VERIFICATION.md)

## Registry evidence — separate unmerged branch only

The 30-component registry is **not on main**. It exists on `feat/unified-field-registry-online-20261220` at `a1ebeb389d2b5275451b7f63cdb0af85b5c939af`. Muse independently reported 12/12 registry tests passing on Node v24.22.1. Reported status counts are 5 measured-in-repo, 22 briefed-not-collected, 3 local-only-unprobed, and 0 awaiting-input. Treat it as branch-only evidence; it does not prove 30 live components or runtime wiring.

[Open the unmerged registry branch](https://github.com/HeavenzFire/HeavenzFire/tree/feat/unified-field-registry-online-20261220/UnifiedField/registry).

## Commercial sequence and gates

1. **Reply:** wait for the already-submitted first inquiry response. Do not resend or duplicate it. The second prospect draft remains for Zach's Monday decision.
2. **Demo:** Zach authorizes contact and chooses a time; run the 15-minute synthetic-data-only walkthrough.
3. **Paid assessment:** written agreement and payment terms accepted; $250 received; one machine, one workflow; no client data during assessment; measured baseline and written findings.
4. **Pilot:** only after a go decision, a separate written scope, security/privacy plan, acceptance criteria, rollback plan, and accepted payment terms. Draft range $1,500–$2,500.

No contact, sending, scheduling, posting, spending, or work on a prospect's system is authorized by this packet. All contact requires Zach's explicit authorization.

## Run the claims guard

From repository root:

```sh
node --test services/sovereign-pilot/claims-guard.test.mjs
```

The checker is a pure function over supplied document strings. The tests load the two Markdown files, require all four honesty lines in both, and reject each configured forbidden claim pattern. No dependencies, network calls, telemetry, CDN, or external assets are used.

## Acceptance boundary

Passing the claims-guard tests means only that these two authored documents contain the required disclosures and do not match the configured forbidden patterns. It does not verify commercial performance, client demand, security, compliance, model quality, local deployment, or revenue.
