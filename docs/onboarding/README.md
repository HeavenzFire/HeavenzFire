# Q10 — Collaborator Onboarding Pack

**Repository:** `HeavenzFire/HeavenzFire`  
**Worker branch:** `worker/onboarding-q10-20261214`  
**Status:** Draft for owner review; no collaborator has been contacted or granted access.

## Non-negotiable operating rules

1. **No outreach without Zach's exact approval.** This pack is internal preparation only. Do not email, message, invite, tag, assign, or otherwise contact a prospective collaborator until Zach approves the exact person, channel, and message.
2. **No credential sharing.** Never request, paste, commit, or transmit passwords, API keys, personal access tokens, recovery codes, private keys, or session cookies. Each approved contributor uses their own identity and least-privilege access.
3. **No access by implication.** Reading this pack, being named in a discussion, or receiving a link does not grant repository, device, network, or production access.
4. **Lawful self-hosting only.** Work only on systems, accounts, networks, origins, and devices Zach owns or is explicitly authorized to administer. No quota circumvention, rate-limit evasion, account sharing, or unauthorized testing.
5. **Branch-only development.** Work on a named `worker/*` or approved topic branch. Never commit directly to `main`. Changes enter integration only through the documented review and approval gates.
6. **Privacy by default.** No telemetry, analytics beacons, third-party tracking, or outbound reporting. Network egress is denied by default; explicitly allow only documented, necessary destinations after owner approval.
7. **No unattended actuation.** IoT changes are staged against a digital twin or test fixture first. Physical actuation requires explicit owner approval and verified safety interlocks.

## Onboarding sequence

1. Zach approves a named person, exact scope, access tier, channel, and duration.
2. Zach provisions that person's own account and grants the minimum required permissions. Use time-bounded access where the platform supports it.
3. Contributor reads this pack, the repository security policy, applicable subsystem docs, and the current branch protection rules.
4. Contributor completes the local development setup and runs the offline baseline checks.
5. Contributor requests a scoped task; Zach confirms device/origin ownership and test boundaries before any live-device work.
6. Contributor creates a dedicated branch, makes small auditable commits, and attaches the evidence packet.
7. Muse performs independent verification; Zach reviews the outcome and explicitly approves or rejects integration. No automated worker merges to `main`.

## Access tiers and responsibilities

See [ACCESS-MATRIX.md](ACCESS-MATRIX.md). Roles are capability boundaries, not a list of people. No individual is assigned by this document.

## Development environment

See [DEV-SETUP.md](DEV-SETUP.md). Prefer local tools and offline tests. A cloud IDE, hosted model, or external build service is optional—not a prerequisite—and must not be used to bypass quotas or access controls.

## Desktop and IoT load procedure

See [DEVICE-LOAD.md](DEVICE-LOAD.md). Load tests begin in an isolated local fixture. A live device is eligible only after ownership, authorization, backup, rollback, and safety checks pass.

## Contribution and verification

See [CONTRIBUTION-VERIFICATION.md](CONTRIBUTION-VERIFICATION.md). Every change must identify its scope, tests, risks, evidence, and rollback path.

## Quota saturation behavior

The system must degrade safely when any provider, model, CI runner, API, or local resource reaches its limit:

- Stop new work; do not retry aggressively or rotate identities, keys, IPs, accounts, or providers to evade limits.
- Preserve queued work locally with bounded storage and an explicit expiry/retention policy.
- Use only already-authorized local/offline capabilities when available.
- Surface a clear `QUOTA_BLOCKED` or `RESOURCE_EXHAUSTED` state with the affected component and recovery condition.
- Resume only after the legitimate quota window resets or the owner authorizes a lawful capacity change.
- Never represent a blocked operation as successful. Keep an auditable local event record without outbound telemetry.

## Definition of done

- [ ] Zach approved the exact collaborator, scope, access tier, and duration.
- [ ] Individual account and least-privilege permissions verified.
- [ ] No secrets in source, logs, evidence, or chat.
- [ ] Local setup and offline checks pass.
- [ ] Device/origin scope and safety plan documented where applicable.
- [ ] Branch is not `main`; PR targets the approved integration branch.
- [ ] Muse verification is recorded.
- [ ] Zach's explicit approval is recorded before integration.
- [ ] Evidence packet is complete and reproducible.

**Current state:** Documentation prepared on a worker branch only. No outreach, invitation, access grant, device contact, quota workaround, or merge to `main` was performed.
