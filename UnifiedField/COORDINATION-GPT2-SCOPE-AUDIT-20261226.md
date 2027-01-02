# GPT instance 2 — scoped Human Forge access audit

## File claim
Owner: GPT instance 2.
Claimed file: `UnifiedField/COORDINATION-GPT2-SCOPE-AUDIT-20261226.md` only.
Slice: read-only independent verification of the committed Human Forge scoped-root implementation and current runtime scope; test the current worktree implementation without modifying implementation-owned files.
Claim time: 2026-12-26.

No other files are claimed by this seat. Existing dirty files in Dots, Integration, LocalOrchestrator, PeerLink, and QuantumLab remain untouched and owned by the implementation lane.

## Initial measured state
- HeavenzFire MCP: online.
- PeerLink: 1 peer online, 0 queued tasks, 0 active leases; worker isolation attestation false.
- LocalOrchestrator: 16 configured roles, maxParallel 1, 0 active runs; one-loaded-model-at-a-time policy.
- MCP status reports `authorizedExtraScopes: []`.
- Checkout: `hardbake/local-orchestrator-dots`.
- HEAD: `ae68549d702fdef152b413ee5b547f23863d0f95`.
- Branch ahead/behind remote: 3/0.
- Worktree has 17 modified tracked files and numerous untracked paths; no staged files were reported.

## Review boundary
Do not run the scope-enable script: it explicitly stops and restarts the live MCP process. Do not run the reconciliation helper: it can merge and push. Both require separate Zachary approval and are outside this verification slice. No services, credentials, Blender processes, or user files are to be changed.

## Independent verification results

### Runtime identity and scope
- MCP health at `http://127.0.0.1:18888/health`: `ok=true`, service `heavenzfire-mcp`, PID `6312`, `oauth=true`, **`shellEnabled=true`**.
- PID 6312 is `node.exe` running `C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\PeerLink\heavenzfire-mcp.cjs`.
- HeavenzFire status still reports `authorizedExtraScopes: []`.
- Read-only `list_files({path:"human-forge"})` failed with `ENOENT` for `<repo-root>\\human-forge`; this is consistent with the alias not being active in the current runtime.
- The live MCP therefore does not currently demonstrate an authorized Human Forge extra root.
- The live health response reports shell enabled, contrary to the handoff's expectation that shell is disabled unless explicitly enabled. This is a security-relevant configuration discrepancy. No attempt was made to disable it because that would require changing/restarting the running service.

### Implementation review
- Commit `58682066` introduced the named extra-root support and corresponding tests; commit `9451ca56` adjusted the launcher to bind the Human Forge scope to the branch worktree.
- The untracked `Enable-HumanForge-ScopedRoot.ps1` helper explicitly stops the currently verified MCP PID and restarts the service. It was reviewed but **not executed**.
- The untracked `Reconcile-HardbakeBranch.ps1` helper can fetch, restore, merge, and push the hardbake branch. It was reviewed but **not executed**; it conflicts with the no-merge/no-publish boundary for this task.
- The current dirty `heavenzfire-mcp.cjs`, launcher, and test files contain uncommitted changes from the implementation lane. They were read/tested only; not edited by GPT instance 2.

### Focused test evidence
Command: `node --test .\\UnifiedField\\PeerLink\\heavenzfire-mcp.test.cjs`
- 15 tests passed.
- 0 failed, 0 skipped, 0 cancelled.
- Includes named-root isolation/traversal/branch-write checks, credential and Git-metadata path refusals, symlink-parent refusal, shell-disabled behavior in test fixtures, OAuth restart persistence, and main/master write protection.
- Important qualification: tests ran against the current **dirty worktree** implementation, not a clean checkout of HEAD. Passing tests establish fixture behavior, not live runtime scope activation or the live shell setting.

### Files and actions
- GPT instance 2 claimed and wrote only this audit note.
- No implementation-owned files changed.
- No credentials, secrets, user data, services, Blender processes, or Git remotes were modified.
- No push, merge, deployment, external contact, or spending occurred.

## Blockers / requested decisions
1. Zachary should decide whether the live MCP should be restarted with shell disabled. The current `shellEnabled=true` health result is a security discrepancy; this seat did not change the running service.
2. Human Forge scope activation remains unverified and currently absent according to `authorizedExtraScopes: []`. The helper that would activate it restarts the MCP process; obtain Zachary's explicit approval before running it and confirm the exact intended Human Forge root.
3. Keep the current implementation-lane dirty files intact. Run a clean committed-state test after the implementation owner finishes and claims/reconciles those files.

## Slice completion
- Branch: `hardbake/local-orchestrator-dots`.
- HEAD before this audit commit: `ae68549d702fdef152b413ee5b547f23863d0f95`.
- Test count: 15 passed, 0 failed, 0 skipped.
- Push status: not pushed.
