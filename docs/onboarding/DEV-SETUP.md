# Local-First Developer Setup

## Supported posture

- Use a personally controlled workstation and locally installed tools.
- Keep the working copy and test fixtures local by default.
- No account sharing, quota bypass, identity rotation, or unauthorized service access.
- No telemetry or automatic uploads. Disable optional analytics and crash reporting in tools where configurable.
- Do not place credentials in repository files, shell history, screenshots, or logs.

## Prerequisites

Install only the toolchain required by the assigned subsystem. Confirm versions against that subsystem's lockfiles and CI configuration before changing dependencies.

Typical repository workflow:
- Git
- The language runtime and package manager specified by the target module
- Python only for Python modules and their declared test dependencies
- Container runtime only when a task explicitly requires an isolated container test

Do not install a global toolchain version that conflicts with the repository's pinned version.

## Clone and branch

```powershell
git clone https://github.com/HeavenzFire/HeavenzFire.git
Set-Location HeavenzFire
git switch main
git pull --ff-only
git switch -c worker/<task>-<yyyymmdd>
git status --short --branch
```

The branch creation command is a local example. Replace the placeholder with a unique task name. Do not push to or commit on `main`.

Before pushing, verify:
```powershell
git branch --show-current
git status --short
git log -1 --oneline
```

The active branch must begin with `worker/` or another explicitly approved topic prefix. If it says `main`, stop and create the task branch before editing.

## Baseline checks

Read the root README, contributing guide, security policy, relevant subsystem README, and the exact test instructions for the changed paths. Run the narrowest relevant offline tests first, then the broader suite if local resources permit.

Record:
- OS and version
- Runtime/tool versions
- Commit SHA and branch
- Exact command lines
- Exit codes and test counts
- Whether tests ran offline
- Any skipped tests and why

Never claim a test passed if it was not run. Distinguish `PASS`, `FAIL`, `BLOCKED`, and `NOT RUN`.

## Secrets and configuration

- Copy only documented `.env.example` files to local ignored files, if the project uses them.
- Verify the local secret file is ignored before adding values.
- Use dummy values for tests.
- Do not upload environment dumps or full process listings; they can contain tokens.
- Before committing, inspect staged changes and scan for likely secrets.

## Offline-first workflow

1. Prepare dependencies from trusted, already-authorized sources.
2. Disconnect network access or use a controlled offline test environment.
3. Run tests against local fixtures.
4. Confirm no unexpected outbound connections are attempted.
5. Reconnect only for an explicitly approved repository operation, such as pushing the task branch or opening its PR.

If an external dependency is unavailable, report `BLOCKED`; do not replace it with an unapproved mirror or bypass a provider limit.

## Resource and quota saturation

A quota is an authorization/availability boundary, not a challenge to defeat. When saturated:
- Stop calls and respect provider retry guidance.
- Do not create additional accounts, rotate credentials, proxy traffic, or disguise usage.
- Preserve the task state locally and report the exact blocking service and retry condition.
- Continue only with independent offline tests and work that does not depend on the blocked service.
- Resume when the legitimate quota resets or an authorized capacity plan is approved.

## Pre-push checklist

```powershell
git diff --check
git status --short
git diff --cached --stat
```

Review the diff for secrets, personal data, unrelated files, generated artifacts, telemetry, and undocumented network destinations. Push only the task branch using the approved account. Do not force-push shared branches.
