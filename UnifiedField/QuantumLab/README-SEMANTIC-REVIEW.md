# Independent semantic-review contract

This module adds a strict, separately callable review contract for Unified Field run reports. It is deliberately not wired to convert the existing 16-role run into a release success.

## Why this exists

The 16-role orchestrator currently reports structural completion while retaining `review_required`. Role-specific output checks do not establish factual correctness, test execution, or acceptance-criteria satisfaction.

## Contract

A reviewer must return strict JSON using schema `heavenzfire.semantic-review.v1`:

- `verdict`: `pass`, `fail`, or `review_required`.
- `reviewerModel`: model identifier distinct from every model used by the execution roles.
- `reviewedAt`: valid date-time string.
- `criteria`: unique criterion IDs, each with status `met`, `not_met`, or `unknown`, an explanation, and at least one evidence reference.
- `unsupportedClaims`: claims that lack support.
- `blockers`: unresolved blockers.

A semantic assessment passes only when every required criterion is present and marked `met`, every criterion has evidence references, the reviewer model is independent of the execution models, and there are no unsupported claims or blockers.

## Important boundary

This module validates the review response's structure, independence declaration, and evidence-reference presence. It does **not** verify that referenced files, tests, runtime observations, or claims are true. Human or tool-based evidence verification remains required. Therefore this module must not set the overall release status to `ok=true` or remove the existing release review gate.

## Use

```js
const { parseSemanticReview, validateSemanticReview } = require('./semantic-review.cjs');

const review = parseSemanticReview(rawReviewerJson);
const result = validateSemanticReview(review, {
  requiredCriteria: ['local-inference', 'durable-state', 'authorization-audit'],
  roleModels: report.modelsUsed
});
```

Run tests with:

```powershell
node --test (Join-Path $root 'semantic-review.test.cjs')
```
