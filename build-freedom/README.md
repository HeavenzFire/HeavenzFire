# Build-Freedom Verification Suite

Branch-only checklist, offline policy verifier, and privacy-minimal evidence recorder for Integrity Gatekeeper maintenance.

## Scope and honest boundary

This suite validates the checked-in site-profile policy and produces a local JSON evidence record. It does **not** install a userscript or extension, change browser settings, inspect live traffic, contact any site, or prove that telemetry is blocked. A PASS means only that the offline policy invariants passed. The recorder explicitly leaves live browser checks as `NOT_RUN` and launch status as `NOT_ESTABLISHED`.

A service worker is not deployable into `chatgpt.com` or `muse.ai` by console/userscript injection. The two third-party profiles prohibit service-worker registration. A service worker is permitted only for a verified Zach-owned origin, with same-origin hosting and a reviewed scope.

## Correct site profiles

- `chatgpt.com`: ChatGPT web application. Preserve authentication, conversations, streaming, WebSockets, uploads/downloads, and application state.
- `muse.ai`: current Meta Muse personal AI agent profile. Preserve agent conversations, connected-service authorization, browser interactions, background-task status, and library/application state. Do not assume video hosting.
- `skiv.com`: separate profile for the former muse.ai video-hosting platform, rebranded to Skiv in March 2026. Video/player checks belong here.
- `owned_origin_template`: first-party service-worker profile. Use only after verifying ownership and same-origin hosting.

Unknown requests fail open. Telemetry interception is targeted only. Do not record cookies, credentials, request bodies, user identifiers, or full browsing histories.

## Run locally

Requires Python 3.10+; standard library only.

```bash
python -m unittest -v
python verify.py --write-evidence evidence/latest.json
```

Exit code `0` means offline profile-policy checks passed. Exit code `1` means validation failed. The JSON report records runtime, profile hash, available Git metadata, failures, and explicit NOT_RUN live checks.

## Installation / operational order

- [ ] Preserve a known-good Gatekeeper version and browser profile.
- [ ] Configure reviewed uBlock/hosts rules first; do not block unknown endpoints.
- [ ] Install/update the userscript at document-start; keep endpoint mocks narrowly scoped.
- [ ] Verify authentication, normal app workflows, streaming, and reload behavior before enabling additional rules.
- [ ] Register a service worker only on an owned HTTPS/localhost origin, from a same-origin script, with a narrow scope.
- [ ] Keep independent rollback controls for userscript, network rules, and owned-origin service worker.

## Triage / rollback

- Login or session failure: disable the userscript first; if unresolved, disable only the relevant custom network rules. Preserve identity-provider and session-renewal requests.
- ChatGPT streaming failure: disable fetch/XHR mocks first; then inspect only the implicated network rule. Preserve SSE and WebSocket paths.
- Meta Muse task or connected-service failure: disable the userscript first, then the narrow custom network rule. Preserve agent API, consent, browser-action confirmation, and background-task status.
- Skiv playback failure: disable the implicated media/player interception first; preserve media segments, captions, and player initialization.
- Owned-origin failure: unregister only that owned origin's service worker and restore the prior worker/cache version.

Do not clear all browser data as a first response. Change one layer at a time and record the failing test and rollback result.

## Weekly verification ritual

- [ ] Record browser, userscript, filter-list, and owned-worker versions.
- [ ] Run the offline suite and retain its JSON report locally.
- [ ] Manually verify login, primary workflows, streaming/media where applicable, and reload for each used profile.
- [ ] Inspect browser network tools for specifically enumerated telemetry targets and confirm essential requests still succeed.
- [ ] Record only endpoint classifications and aggregate outcomes; redact query values and all credentials/payloads.
- [ ] Test rollback for each changed layer.
- [ ] Keep unknown endpoints allowed pending classification.

## GO / NO-GO

GO for a *profile-policy suite* requires all offline tests to pass. GO for a *telemetry-blocking launch* additionally requires dated browser captures showing each named target blocked, essential workflows passing, false-positive review, independent rollback tests, and an evidence report identifying browser and exact Gatekeeper/filter versions. A static test PASS alone is never a telemetry-blocking launch.

NO-GO if authentication, conversations, streaming, connected-service consent, background tasks, media playback (Skiv), or rollback fails; if essential requests are blocked; or if the claim exceeds the observed evidence.

## Versioning

- Baseline: Integrity Gatekeeper v1.2.0.
- Candidate: v1.3.0; preserve v1.2.0 as rollback artifact.
- Record source commit/hash, exact rule changes, test report, and browser version for every release. Patch releases require regression tests; behavior-changing releases require the full suite and manual site verification.
