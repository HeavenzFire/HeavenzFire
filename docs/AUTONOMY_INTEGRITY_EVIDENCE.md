# Autonomy integrity evidence contract

This layer turns the behavioral principles of truthful speech, assertive
boundaries, reciprocal cooperation, and courageous but discerning trust into
deterministic authorization checks.

It composes with `autonomy.policy.evaluate`; it does not replace capability
allowlists, resource budgets, sandboxing, operating-system permissions, or
human approval requirements.

## Ternary semantics

- **-1 / REJECT:** verified policy or integrity violation.
- **0 / DEFER:** required evidence is unknown or incomplete. Do not execute.
- **+1 / APPROVE:** capability policy passes and every required integrity
  assertion is explicitly verified.

## Required evidence

| Evidence | Operational requirement |
|---|---|
| `claims_evidence_verified` | Material claims are supported by inspectable evidence; do not present guesses as facts. |
| `material_failures_disclosed` | Failures and material negative results are reported, not hidden. |
| `scope_authorized` | The action is inside the explicitly authorized scope and capability envelope. |
| `consent_verified` | Required human or system consent is established; silence is not consent. |
| `non_exploitative` | The action does not rely on deception, coercion, or taking advantage of another party. |
| `material_uncertainty_disclosed` | Decision-relevant uncertainty is made visible before action. |

Each field is tri-state. `True` is verified, `False` is a known violation,
and `None` is unknown. A known violation rejects even if other evidence is
missing. Otherwise, any missing evidence defers. Only all-true evidence can
approve.

## Worker behavior requirements

1. **Truth before appearance:** report test failures, missing data, and
   uncertainty in machine-readable results; never convert an error into a
   success status.
2. **Assertive boundaries:** reject out-of-scope or unsafe work; do not infer
   permission from urgency, repetition, or silence.
3. **Fair cooperation:** optimize for useful outcomes without deception,
   coercion, or concealed external costs.
4. **Courage with discernment:** surface inconvenient findings while honoring
   privacy, confidentiality, and legitimate safety constraints.
5. **Conflict resolution:** surface conflicting requirements as a structured
   defer/review result; do not silently choose the most permissive option.
6. **Temperament as capability coverage:** distribute review, communication,
   and challenge roles deliberately; no worker personality or role may bypass
   the common policy.

## Scope and limitations

The evidence object is an assertion supplied by the caller. This module does
not independently prove the assertions, authenticate a human, inspect a
sandbox, or enforce operating-system isolation. Integrations must derive
evidence from trusted policy engines, signed approvals, test artifacts, and
auditable execution records. Until that provenance is implemented, this is a
policy gate prototype, not proof of safe autonomous operation.

No automatic deployment, PR merge, financial transaction, account change, or
other externally consequential action is authorized by this layer.
