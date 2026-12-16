# Facebook /tr HAR capture — reproducible evidence protocol

Repository: HeavenzFire/HeavenzFire
Branch: evidence/facebook-tr-har-capture-20261216
Base: main
Status: capture plan only; no HAR captured and no blocking claim.

## First build
Define a controlled capture protocol for facebook.com/tr: record browser/version, clean profile, consent/permission state, exact navigation steps, timestamps, request/response metadata, initiator, redirect chain, and capture hashes. Separate observed request facts from inferred ownership/purpose. Redact cookies, authorization headers, tokens, personal identifiers and unrelated browsing. Preserve an original only in owner-controlled secure storage; publish a redacted derivative and manifest.

## Proposed tests
`python -m unittest discover -s evidence/tests -v`

Validate HAR JSON structure, secret redaction, timestamp/order integrity, request deduplication, URL-classification provenance and evidence-manifest hashing.

## Evidence packet
Original HAR hash, redacted derivative hash, capture environment, DevTools export method, request inventory, initiator/response evidence, classification confidence, exclusions and independent replay.

## Limits
A HAR shows browser-observed requests for one controlled session; it does not by itself establish all telemetry, browser-native behavior, server-side processing, or that a request was successfully blocked. No credential capture, third-party account access or unrelated browsing.
## Exact facebook.com/tr capture procedure — 2026-12-16

### Baseline capture

1. Use a new temporary Chromium profile with no signed-in Facebook account, no imported cookies, no saved credentials, no unrelated extensions, and no personal browsing history. Record browser build, OS, timezone, profile state, and UTC start/end timestamps.
2. Open DevTools before navigation. Network panel: enable Preserve log and Disable cache; clear the log; capture all requests, then filter for `/tr` and `facebook.com/tr`. Do not log in, submit forms, accept optional tracking consent, or interact with ads to force a request.
3. Navigate once to `https://www.facebook.com/` and wait a fixed, recorded interval. If no `/tr` request appears, record `not observed in this session`; do not infer that the endpoint is unused or that telemetry is absent.
4. For each observed `/tr` request, record method, host/path, resource type, status, initiator stack, redirect chain, start/end time, response MIME, transfer size, and whether the request completed, failed, or was blocked. Preserve exact URL only in the owner-controlled original; redact all query values and fragments in the derivative.
5. Export HAR and capture CDP Network events (`requestWillBeSent`, `responseReceived`, `loadingFinished` / `loadingFailed`) so the initiator and redirect chain can be checked independently. Record the browser's consent state and whether any service worker controlled the page.
6. Keep the raw HAR only in owner-controlled local encrypted storage. Hash the raw file locally. Produce a redacted derivative with Cookie, Authorization, Set-Cookie, request/response bodies, query values, fragments, user identifiers, and unrelated URLs removed. Hash the derivative separately. Never commit raw HAR or secrets to Git.

### Enforcement comparison

- Repeat in a second clean profile with the exact Gatekeeper/extension build and policy version recorded. Capture the same fields and compare baseline vs enforcement-on.
- Distinguish browser-observed request, request blocked by browser rule, request intercepted in page JavaScript, request failed for unrelated reasons, and request successfully delivered. A synthetic HTTP 204 from a page hook is not proof of network-level blocking.
- If the baseline request is absent, do not claim Gatekeeper blocked it. If a request is blocked, retain browser rule ID / block reason and confirm no successful socket/connection using browser NetLog or an isolated-process packet capture.
- Preserve functional control requests separately and review false positives. One `/tr` observation does not establish the purpose of all requests or all Meta data processing.

### Required evidence manifest

Record original and derivative SHA-256 hashes; exact capture steps; profile and consent state; browser/OS versions; extension/userscript versions and permissions; timestamps; request count; `/tr` count; request outcome classification; initiator and redirect evidence; redaction rules; exclusions; independent reviewer; and reproducible rerun instructions.

### Submission status

**BBB complaint: NOT SUBMITTED.** No BBB filing, external contact, complaint upload, or public post was performed in this run. No submission receipt or reference number was found in the retrieved prior-work context. This status is not a statement about whether Meta has responded to any other communication.

**Current status:** plan only. No Facebook navigation, `/tr` HAR capture, packet capture, or BBB submission was performed in this lane.
## Local capture artifact tooling — 2026-12-16

Added `evidence/facebook_tr_har.py` and `evidence/tests/test_facebook_tr_har.py`, with workflow `.github/workflows/facebook-tr-har-tools.yml`.

- The utility reads a locally captured HAR only; it makes no network calls.
- It filters to observed facebook.com subdomain `/tr` entries, removes unrelated URLs/page metadata, redacts query values and non-allowlisted headers, removes cookie arrays and request/response bodies, and emits separate raw/redacted SHA-256 hashes in a manifest.
- Zero matching entries are explicitly described as “not observed in this HAR capture,” not proof of no telemetry.
- Synthetic tests cover filtering, redaction, hash manifest integrity and raw-file immutability. No real HAR was captured or processed in this run.
- The output is a narrow `/tr` evidence extract, not a full browser traffic inventory or a whole-device egress proof. Pair it with CDP/NetLog and OS-level packet/firewall evidence under the previously documented capture plan.

**Current state:** tooling ready for a controlled owner-run capture; real Facebook navigation and capture remain unperformed. BBB complaint remains NOT SUBMITTED.
### HAR redactor CI result

- Workflow run: [49908671583](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49908671583), exact tested head `66b00fd41fc79bb390475b7b951da07d49fd4163`.
- **3 tests passed, 0 failed**: filter-to-/tr, sensitive-data removal, zero-observation caveat, raw-file immutability and SHA-256 manifest.
- No real HAR, browser session, Facebook navigation, CDP trace, NetLog or packet capture was performed.