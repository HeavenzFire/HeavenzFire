# Collaborator onboarding

## Non-negotiable operating rules

- Zach is the machine owner and final access authority.
- No one is contacted, invited, assigned, or granted access until Zach approves the exact person and exact message/action.
- Never request or share passwords, PATs, runner tokens, SSH private keys, recovery codes, or local MCP bearer tokens in chat, issues, commits, or screenshots.
- Use individual GitHub accounts and GitHub's own invitation flow. No shared accounts.
- Grant the minimum repository permission required, for the shortest practical period. Review access monthly and revoke it when the task ends.
- No direct pushes to `main`; use named branches and pull requests. No collaborator merges without Zach's explicit approval.
- Do not run contributor-supplied code on ZDH. CI uses disposable GitHub-hosted runners unless Zach separately approves a reviewed, fixed-operation workflow on the self-hosted runner.
- No access to ZDH filesystem, local model data, secrets, private archives, or local services by default.

## Roles and access tiers

| Role | GitHub tier | Permitted work | Explicitly excluded |
|---|---|---|---|
| Zach / Owner | Admin | Machine ownership, access decisions, protected settings, final approvals | None within this project |
| Maintainer | Maintain only if essential; otherwise Write | Triage assigned work, review branch changes, maintain docs/workflows | Admin settings, secrets, ZDH access, merge to main without Zach |
| Builder | Write | Feature branch, tests, PR, documentation | Main pushes, secrets, machine access, releases |
| Reviewer | Read; PR review | Inspect diffs, tests, threat model, evidence | Write access, secrets, machine access |
| Observer | Read | Read public/project documentation and approved evidence | Private data, issue assignment, write access |
| Temporary CI operator | No standing role; owner-controlled runner registration | Execute one approved fixed workflow on ZDH | Arbitrary shell, arbitrary workflow, persistent admin access |

Use GitHub's native least-privilege permissions; role names in this guide do not automatically grant access.

## Contribution flow

1. **Intake:** contributor submits a problem statement, expected files, test plan, risk notes, and rollback plan. No secrets or personal data.
2. **Authorization:** Zach approves the named contributor, exact repository permission, task scope, and expiry. No approval means no invite.
3. **Branch:** create a scoped branch from the agreed base. Never target `main` directly.
4. **Build:** keep changes small; add tests; pin dependencies; avoid telemetry and hosted-service assumptions.
5. **Self-check:** run formatting, syntax checks, unit tests, dependency audit where applicable, and secret scanning.
6. **Evidence:** PR states repository, branch, full commit SHA, exact commands, pass/fail counts, and anything not run.
7. **Review:** independent reviewer checks code, permissions, data flows, threat model, and rollback. Review is not approval to merge.
8. **Zach approval:** Zach approves exact PR/head SHA and merge decision. Muse verification remains a separate gate when required by project policy.
9. **Closeout:** remove temporary access, runner registration if applicable, and task-specific credentials; retain non-secret evidence.

## Access request template (do not send automatically)

- Person's GitHub handle:
- Exact task:
- Requested tier:
- Repositories:
- Start and expiry:
- Data/services needed:
- Why lower access is insufficient:
- Zach decision:
- Exact approved invitation text:

## Reporting a security concern

Stop the affected workflow, do not investigate beyond authorized scope, preserve relevant non-secret logs, and notify Zach through a channel Zach has explicitly approved. Do not publish vulnerability details or contact third parties without approval.
