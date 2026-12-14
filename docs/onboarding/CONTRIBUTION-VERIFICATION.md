# Contribution and Verification Flow

## 1. Task intake

Every task begins with a bounded scope record:
- Task ID and owner
- Problem statement and expected outcome
- Repository paths and components in scope
- Devices/origins in scope (empty unless specifically approved)
- Threat model and privacy impact
- Dependencies and quota/resource requirements
- Acceptance tests and rollback plan

A contributor must not expand scope unilaterally.

## 2. Branch and implementation

- Create a dedicated `worker/<task>-<date>` branch from the approved base.
- Keep commits small, descriptive, and attributable to the contributor's own account.
- Never commit directly to `main`.
- Do not add secrets, telemetry, tracking, remote-control behavior, or undeclared network destinations.
- Include tests for normal, failure, offline, saturation, and recovery paths as relevant.
- For device work, use fixtures/digital twins before any live device.

## 3. Required verification

| Gate | Required evidence | Pass condition |
|---|---|---|
| Scope | Task record and authorization | Changed files and targets stay in scope |
| Static quality | Lint/type checks/build | Commands and exit codes recorded |
| Unit tests | Focused test output | All required tests pass |
| Offline behavior | Network-isolated run | Core approved behavior works without external dependency |
| Egress | Firewall/rule test and connection observation | Default deny; only approved local/explicit flows |
| Privacy | Config and source review | No telemetry, secrets, or unnecessary PII |
| Saturation | Bounded fault-injection results | Backpressure, bounded storage, explicit blocked state |
| Recovery | Restart/rollback evidence | State is recoverable and no false success |
| Device safety | Fixture + interlock evidence | No physical actuation without approval |
| Independent review | Muse verification record | Findings addressed or explicitly accepted as residual risk |
| Owner approval | Zach decision | Explicit approval before integration or live rollout |

## 4. Pull request requirements

PR title format:
`[Q10] <scope>: <change summary>`

PR description must include:
- Task ID, branch, base branch, and commit SHA
- Summary and files changed
- Authorization scope and excluded scope
- Tests run with exact commands and results
- Offline and egress results
- Saturation/resource behavior
- Security/privacy review
- Known limitations and unresolved findings
- Rollback instructions
- Evidence packet path and manifest hash

Open PRs as draft until implementation and evidence are ready. Target only the owner-approved integration branch. A PR is a review request, not permission to merge.

## 5. Verification ownership

- Author runs and records tests.
- Muse independently reviews implementation and evidence; record pass/fail/blockers and exact commit SHA.
- Zach makes the final integration decision.
- Do not merge automatically after CI success.
- If any gate is missing, mark `PENDING` or `BLOCKED`; do not label the work verified.

## 6. Evidence packet

Use the naming rules in [evidence/README.md](evidence/README.md). Evidence must be reproducible, minimal, and sanitized. Never include credentials, private keys, personal contact details, raw home network captures, or unrelated user data.

## 7. Completion states

- `PASS`: required check ran and passed.
- `FAIL`: check ran and failed.
- `BLOCKED`: could not run because of a documented dependency, quota, permission, or hardware blocker.
- `NOT RUN`: no attempt was made.
- `UNVERIFIED`: evidence is incomplete or has not received independent review.

A blocked quota is not a failed test and must not be hidden. A skipped test is not a pass.
