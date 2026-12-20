# OpenCode scoped worktree adapter

The HeavenzFire adapter requires OpenCode v2 or newer and launches its documented non-interactive `opencode run` command inside a newly created detached Git worktree. It supplies a temporary primary agent whose ordered permissions deny every tool by default, then allow only read, glob, grep, and in-worktree edit operations. Shell, network, subagents, external directories, and all other tools remain denied.

Official CLI reference: https://opencode.ai/docs/cli/commands/
Official agent and permission references: https://opencode.ai/docs/agents/ and https://opencode.ai/docs/permissions/

## Contract

`createOpenCodeWorktreeAdapter({ repoRoot, worktreeParent, openCodeBinary?, gitBinary?, timeoutMs?, maxBuffer?, env? })`

`adapter.run({ taskId, intent, baseRef })`

- The repository root and worktree parent must be existing canonical non-symlink directories; the worktree parent must be outside the repository.
- The adapter checks the CLI version and fails closed unless OpenCode v2 or newer is present.
- The base ref is resolved to an immutable commit SHA before worktree creation.
- Git creates a detached worktree beneath the configured worktree parent.
- OpenCode runs with `--standalone --format json --agent <temporary-agent-id>`.
- The temporary agent config is removed after the run.
- The worktree is preserved for human inspection.
- The adapter captures model output, tracked Git diff, bounded untracked file contents, status, and `git diff --check`.
- Sensitive environment files, Git metadata, and the temporary agent configuration are denied to the agent.
- It does not stage, commit, push, merge, deploy, or run tests.
- The report explicitly sets verification to `NOT_RUN` and release state to `HOLD`.

## Security boundary

The OpenCode permission profile is an application-level restriction, not an OS sandbox. For higher assurance, run the adapter inside a disposable container or VM with restricted filesystem mounts, no secrets, and network disabled. The adapter itself never constructs a shell command: it invokes Git and OpenCode with fixed argument arrays using Node's `execFile`.

The task intent is untrusted input and is passed as one CLI argument, not interpolated into a shell command. Do not enable OpenCode's `--auto` flag. Do not grant the agent shell or external-directory access.

## Review and promotion

The returned worktree is a proposal, not a trusted patch. Run independent tests and security review against the exact worktree diff, capture evidence, and only then consider a separately authorized patch application. Release remains HOLD until the normal HeavenzFire verification and human approval gates pass.

## Read-only reviewer

The repository also includes `.opencode/agents/heavenzfire-reviewer.md`, a persistent read-only reviewer profile. It denies every tool by default and allows only read, glob, and grep.
