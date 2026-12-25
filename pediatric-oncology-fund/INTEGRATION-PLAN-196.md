# Integration plan — 196-commit divergence (plan only)

No rebase, merge, cherry-pick, branch movement, or PR operation is authorized by
this document. The current hardening branch remains isolated.

1. Freeze and record the exact hardening branch HEAD and the exact current main
   HEAD; capture a full commit graph and merge-base.
2. Compare the full 196-commit divergence by path and semantic ownership. Identify
   overlapping edits in pediatric-oncology-fund, workflows, policy, and shared
   tooling. Do not infer safety from a clean textual merge.
3. Build a conflict matrix: file, both-side intent, invariant affected, required
   owner decision, and independent test proving preservation.
4. Resolve only in a new integration worktree/branch after Zach explicitly
   authorizes integration. Preserve branch-only constraints; never write main.
5. Re-run the unchanged legacy suite plus all hardening/adversarial tests against
   the integration candidate. Verify switches OFF, execution_authorized false,
   inquiries unsent, financial ledger unchanged, DY11 one-cent variance visible,
   and retired $65M/$44M claim unchanged.
6. Obtain independent review of the complete diff and exact SHA. Report all
   conflicts and test results; stop on any FAIL or ABSTAIN.
7. Only a separate explicit owner instruction can authorize a later merge. This
   plan itself authorizes no integration action.
