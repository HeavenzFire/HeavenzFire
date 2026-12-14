# W4-1 — Automated Evidence Reconciliation

Read-only GitHub REST reconciler for HeavenzFire/HeavenzFire.

## Scope
- Enumerates all branches and all pull requests (including closed/merged), following pagination.
- Captures each PR head ref/SHA, changed-file paths and blob SHAs, commit SHAs, check runs, and commit status.
- Captures check runs and commit status for distinct branch/PR commit heads.
- Emits a JSON snapshot and Markdown index with SHA-256 integrity digest.
- Marks Muse and Zach acceptance UNVERIFIED and every merge gate HOLD.

## Run
Python 3.10+; standard library only.

    python -m unittest discover -s tests -v
    python tools/evidence_reconcile.py --repo HeavenzFire/HeavenzFire --output evidence/W4-1

Set GITHUB_TOKEN or GH_TOKEN for authenticated API quota. Token is read from the environment and is never written to evidence.

## Safety
This tool performs GET requests only. It does not create branches, commits, approvals, PRs, deployments, or merges. GitHub CI metadata cannot establish local runtime, hardware, Muse, or Zach acceptance.
