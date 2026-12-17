# Architecture decision records

## ADR-001 — One ternary vocabulary
Accepted: -1 DENY, 0 ABSTAIN, +1 ALLOW. No boolean-to-allow coercion. Unknown evidence is not permission.

## ADR-002 — Gate before coordinator outbox
Only exact ALLOW plus evidence digest and decision hash may create an outbox command. An outbox is intent, not proof of external-effect atomicity.

## ADR-003 — Local-first, zero telemetry
No analytics or telemetry by default; no network sync without separately verified consent and explicit scope.

## ADR-004 — Durable replay and rollback anchor
SQLite uniqueness and immediate transactions provide local multi-process replay protection. A separate monotonic checkpoint is mandatory; the included fixture is test-only.

## ADR-005 — MV3 ephemeral service worker
No persistent background page; IndexedDB holds replay state. No broad host permissions. No remote scripts or eval.

## ADR-006 — Life-first policy
Imminent harm and verified non-consent/non-extractive violations deny; missing dignity/safety/consent evidence abstains. Revenue and efficiency pressure cannot override safety or dignity.

## ADR-007 — Industry packs are untrusted
Declarative capability adapters; each pack needs a threat model, permission declaration, evidence contract and proof boundary. The core gate is non-overridable.
