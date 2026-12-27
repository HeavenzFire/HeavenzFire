# PR consolidation — live inventory and clean stack ordering

Repository: HeavenzFire/HeavenzFire
Branch: integration/pr-stack-audit-20261216
Base: main
Status: audit plan only; no PR mutation or merge action.

## First build
Snapshot every open PR with number, title, base/head, head SHA, changed paths, CI state, mergeability/conflicts, dependencies and risk class. Build a dependency DAG. Quarantine dirty/conflicted PRs and preserve held/closed decisions. Only clean, independently validated leaves enter a candidate stack.

## Proposed tests
`python -m unittest discover -s tools/pr-audit/tests -v`

Fixtures must cover closed-PR exclusion, dirty/conflict quarantine, dependency cycles, duplicate paths, stale CI SHA, held-PR preservation and forbidden-main writes.

## Evidence
Timestamped open-PR inventory, query count, per-PR state, dependency graph, clean/held/blocked partitions, exact head SHAs, CI evidence, and confirmation that no merge action occurred.

## Current owner-supplied constraints
- PR #188: dirty; do not merge.
- PRs #231–#233: closed; do not retry.
- PRs #152 and #254: held.
- No main writes, no merge, no force push.
