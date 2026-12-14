# Collaborator Roles and Access Tiers

This matrix defines proposed roles only. It does not grant access or identify approved people. Zach must approve each person, scope, duration, and access grant explicitly.

## Roles

| Role | Permitted work | Explicitly excluded |
|---|---|---|
| Observer | Read approved documentation and sanitized evidence | Repository writes, secrets, device/network access, production data |
| Documentation contributor | Propose documentation changes on own branch | Secrets, device access, privileged configuration, direct main writes |
| Software contributor | Work in an assigned code area; run local tests; submit PR | Production credentials, unrelated repositories, live actuation, direct main writes |
| Test / verification contributor | Run approved fixtures, inspect evidence, report defects | Changing the implementation under review without disclosure; production access |
| Device operator | Operate only named Zach-owned devices after explicit approval | Other household/org devices, unrelated networks, unapproved firmware or actuator changes |
| Maintainer (Zach-designated) | Review changes and administer only delegated repository scope | Bypassing approval gates or silently expanding access |
| Owner / approver (Zach) | Approve identity, scope, grants, live tests, and integration | No role may infer or substitute for this approval |

## Tiered permissions

| Tier | Scope | Default permissions | Grant condition |
|---|---|---|---|
| T0 — Public | Public docs and public issue discussion | Read only | No private data exposed |
| T1 — Docs | Assigned documentation paths | Branch/PR write only | Zach approves person and docs scope |
| T2 — Code | Assigned modules and tests | Branch/PR write; no direct main | Zach approves paths and task |
| T3 — Lab | Isolated local fixtures and test devices | Local test execution only | Zach confirms ownership, isolation, and test plan |
| T4 — Named device | Specific listed device and approved operation | Narrow operator access, time-bounded | Exact device, action, window, rollback, and safety approval |
| T5 — Maintainer | Explicitly delegated repo administration | Only named administrative actions | Separate explicit approval; reviewable audit trail |

## Separation of duties

- Contributor authors changes; an independent verifier reviews evidence.
- Muse verifies technical correctness and test evidence; Muse does not grant human access or approve physical actuation.
- Zach is the final authority for collaborator approval, access grants, live-device scope, and integration.
- A contributor must not approve their own privileged change.
- If independent verification is unavailable, mark the change `UNVERIFIED`; do not promote it.

## Identity and credential handling

- Each person uses their own account with MFA where available.
- Never share a personal access token, SSH private key, password, recovery code, browser session, or device pairing secret.
- Prefer short-lived, narrowly scoped credentials issued directly to the named person by the owner.
- Store secrets only in an approved local secret store or platform secret manager; never in Git, issue text, evidence bundles, screenshots, or chat.
- Revoke access promptly at task completion, expiry, role change, or suspected compromise.
- Record grant/revocation metadata (who approved, scope, timestamp, expiry) without recording the secret itself.

## Approval record template

```yaml
approval_id: "Q10-ACCESS-YYYYMMDD-NNN"
approver: "Zach"
person_identifier: "owner-confirmed account handle"
channel: "exact approved channel"
scope:
  repository: "HeavenzFire/HeavenzFire"
  branches: ["worker/*"]
  paths: ["explicit/path/**"]
  devices: []
  origins: []
tier: "T1 | T2 | T3 | T4 | T5"
permissions: ["explicit permission list"]
starts_at: "RFC3339 timestamp"
expires_at: "RFC3339 timestamp"
approved_message_sha256: "hash of exact approved outreach text, or null"
status: "PENDING | APPROVED | REVOKED | EXPIRED"
```

Do not fill this template with guessed identities or inferred consent. Store completed approval records in the approved private location, not in a public repository.
