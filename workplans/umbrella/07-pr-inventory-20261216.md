# PR consolidation — live inventory snapshot

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** integration/pr-stack-audit-20261216  
**Plan commit:** 7bfb7a63d9f3bbbc675158e31e80bcbd62369633  
**Snapshot date:** 2026-12-16  
**Pull request:** #379 (draft; open; unmerged)

## Live count

GitHub open-PR search returned **79 open pull requests**. The prior owner-reported snapshot was 69 on 2026-12-14. Nine new draft PRs were opened in this umbrella session: #374–#382. The live result includes all nine.

## Explicit quarantine / hold rules

- #188: open; owner-designated dirty. Quarantine; do not merge.
- #231, #232, #233: closed. Exclude; do not retry.
- #152: open; owner-designated held. Exclude from candidate stack.
- #254: open; owner-designated held. Exclude from candidate stack.

## Dependency findings from PR descriptions

- #148 is an open main-based integration candidate that says it supersedes overlapping PRs #142, #145 and #146. Its description reports seven successful PR workflows on head `1134599a8ea81f96db2c3c1dacd2e9ed177d1eca`. This is a revalidation candidate only, not merge approval.
- #151 is stacked on PR #149, which is now closed. Reconcile base ancestry and rerun exact-head CI before considering it.
- #152 is stacked on PR #150, now closed, and remains held by owner instruction.
- #156 is stacked on PR #153, now closed. Reconcile base ancestry and rerun exact-head CI before considering it.
- PR #254 remains held regardless of its CI status.

## Conservative review order

1. Revalidate #148 first: verify current head, branch/base ancestry, all required checks, conflicts and independent review.
2. Reconcile #151 against its closed parent #149; only then rerun exact-head checks.
3. Reconcile #156 against its closed parent #153; only then rerun exact-head checks.
4. Keep #152 and #254 held; keep #188 quarantined while dirty.
5. Exclude closed #231–#233 entirely.

This is an ordering for inspection, not a merge queue. No merge, rebase, force-push, PR close/reopen, or main write was performed.
## Reconciliation refresh — 2026-12-16

- The repository REST open-pull-request endpoint (`state=open`, `per_page=100`) returned **79** records; all 79 fit within the returned page. This supersedes the earlier 78-result search snapshot.
- The referenced workstream PRs #373–#383 are open draft PRs and remain unmerged. #356 is also open and is the pediatric parent referenced by #375.
- Review order remains conservative: (1) establish base ancestry and exact-head checks for #148; (2) reconcile #151 to closed parent #149; (3) reconcile #156 to closed parent #153; (4) keep #152 and #254 held; (5) quarantine dirty #188; (6) exclude closed #231–#233; (7) review the new specialist drafts only after each has independent evidence and its own dependencies cleared.
- This is a review order, not authorization to merge or close anything. No PR was merged, closed, rebased, or posted to main.