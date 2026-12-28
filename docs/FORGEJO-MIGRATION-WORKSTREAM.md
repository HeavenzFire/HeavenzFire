# Forgejo / Gitea Migration Workstream

**Status:** PREPARATION ONLY — no migration, provisioning, spend, external contact, or cutover authorized.
**Preferred destination:** self-hosted Forgejo. **Fallback:** self-hosted Gitea if compatibility testing identifies a Forgejo blocker.
**Temporary exception:** GitHub and GitHub Actions remain permitted only for existing repository hosting and CI while this workstream is prepared. Copilot, Edge, Microsoft APIs, and Microsoft PyRIT remain excluded.
**Baseline:** HeavenzFire/HeavenzFire, feature branch feat/heavenzfire-forge-platform-20261227, observed base SHA ffd8447353b605d7bbe7ec213dfd25dd8b49759e (recheck before each migration operation).

## Objectives and invariants

- Move source control and CI to an owner-controlled, non-Microsoft forge without losing commit history, branches, tags, review context, releases, or evidence.
- Keep the current GitHub repository read/write scope limited to approved feature branches and existing CI until an explicit owner-approved cutover.
- No write to main/master, no merge, no force push, no public posting, no external outreach, no credential export into this document, and no new spend without explicit approval.
- Preserve the hybrid online/offline architecture and zero-telemetry preference. Forge and runners should be LAN/VPN-scoped by default; no public listener unless separately approved.
- Keep Windows/PowerShell host dependencies operating during transition. Port and verify them before any decommissioning; do not break the live MCP/watchdog path to remove Microsoft dependencies.
- Do not invoke Copilot, Edge, Microsoft APIs, or PyRIT. Keep the PyRIT catalog entry as policy-excluded history; it is not an allowed adapter.

## Current dependency boundary

| Surface | Current role | Migration treatment |
|---|---|---|
| GitHub repository | Source hosting / review | Temporary exception; mirror and verify all refs before cutover |
| GitHub Actions | Existing CI | Temporary exception; port workflow semantics and runners, then compare results |
| Windows 11 host | Local development / MCP host | Retain during migration; map service, path, DPAPI, PowerShell, and scheduled-task dependencies |
| PowerShell / Task Scheduler | MCP activation and watchdog | Port to a supported Linux service/supervisor only after equivalent health, integrity, restart, and rollback tests |
| Edge binary references | Toolchain/documentation detection only | Keep disabled; remove only after references are understood and the branch migration is complete |
| Microsoft PyRIT | Historical adapter registry row | Mark policy_excluded_microsoft; never execute; retain record |

## Cost and resource assessment

No prices are quoted or purchases authorized. Values below are cost drivers to measure during discovery, not commitments.

| Cost area | Expected baseline | Unknown / to measure |
|---|---|---|
| Forgejo/Gitea software | Open-source software; expected license cost $0 | Confirm selected version, license, and feature requirements before deployment |
| Host compute | Reuse existing owner-controlled hardware if capacity and uptime are adequate | CPU/RAM headroom, disk IOPS, availability, power draw, and failure domain |
| Storage | Existing storage only if capacity and redundancy are proven | Repository/LFS/package size, growth, snapshots, off-host backup capacity |
| Backup | No new service assumed | 3-2-1 design, encryption, retention, restore-test effort, and incremental storage cost |
| Network / TLS | LAN or VPN first; local DNS/CA preferred | ISP/VPN constraints, DNS, certificates, ingress requirements; no public exposure by default |
| CI runners | Reuse isolated owner-controlled runners where possible | Concurrency, build duration, artifact retention, Windows-specific runner needs |
| Operations | Owner-managed | Patch cadence, monitoring without telemetry, recovery drills, and labor hours |
| Migration labor | Internal planning only | Repository count, LFS volume, issues/PR metadata, and workflow conversion complexity |

**Spend gate:** if any line requires paid hardware, hosting, domains, certificates, backup services, or labor, stop at an estimate and request explicit owner approval. No trial or free-tier signup is authorized by this plan.

## Execution stages and acceptance gates

1. **Inventory (read-only).** Enumerate repositories, branches, tags, LFS objects, releases, issues, pull requests/reviews, labels, milestones, wiki pages, packages, Actions workflows, branch protections, environments, and existing runner requirements. Record counts and hashes; do not export secrets.
2. **Architecture decision.** Compare Forgejo and Gitea against required Git hosting, review workflow, Actions compatibility, LFS, release/package support, backup/restore, access control, auditability, and offline operation. Record the chosen version and deployment model; owner approval required.
3. **Host and threat model.** Select an existing owner-controlled Linux host or VM only after resource validation. Define LAN/VPN-only binding, TLS, admin access, firewall, encrypted backups, restore tests, and no-telemetry settings. No provisioning yet.
4. **Read-only mirror proof.** Create a disposable local test instance only after explicit provisioning approval. Mirror all refs from GitHub, verify commit reachability, tags, LFS object integrity, and repository counts. No push-back to GitHub and no public exposure.
5. **Workflow port.** Translate GitHub Actions workflows to Forgejo/Gitea Actions or a documented local runner. Preserve branch protections, concurrency limits, artifact retention, and secret boundaries. Use synthetic fixtures for credentials; do not copy live secrets. Compare per-job results on identical commits.
6. **Operational proof.** Test backup/restore, runner isolation, Windows-only build compatibility, service restart, watchdog recovery, and offline operation. Keep the existing Windows MCP runtime intact until its replacement path has equivalent verified coverage.
7. **Cutover proposal.** Produce a diff of repositories, refs, issues/reviews, workflows, permissions, and CI results. Present downtime, rollback, and cost estimates. Require explicit owner approval for cutover and for any GitHub write/freeze change.
8. **Post-cutover verification.** Recheck all refs and artifacts, run the complete CI matrix, verify backups, and retain GitHub as a read-only rollback mirror until a separately approved retirement decision.

## Rollback requirements

- Keep the original GitHub repository unchanged during the mirror and validation stages.
- Preserve a verified full mirror and backup before any cutover.
- If branch refs, LFS, review metadata, or CI parity fail, abort and continue on the temporary GitHub exception; do not attempt a destructive sync.
- No deletion of GitHub data or credentials as part of this workstream.

## Tracking ledger

| Work item | State | Evidence required before advancing |
|---|---|---|
| Repository and metadata inventory | PENDING | Reproducible counts and ref hashes |
| Forgejo vs Gitea comparison | PENDING | Feature matrix and owner decision |
| Host capacity / cost estimate | PENDING | Measured resource headroom and itemized costs |
| Windows / PowerShell dependency map | IN PROGRESS | Service, scheduled task, DPAPI, path, and activation map |
| Mirror and ref-integrity proof | BLOCKED — provisioning not approved | Owner-approved isolated instance and hash comparison |
| CI workflow port | PENDING | Same-commit per-workflow parity report |
| Backup / restore drill | PENDING | Successful restore evidence |
| Cutover | NOT AUTHORIZED | Explicit owner approval after all gates pass |

**Current outcome:** planning only. GitHub/GitHub Actions remain the narrow temporary exception. No migration has occurred.