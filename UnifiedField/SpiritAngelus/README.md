# Spirit Angelus protocol v1

Purpose: reduce the user's own exposure to unnecessary extraction and engagement pressure while continuing to use services lawfully. This is compliant participation, not shutdown, evasion, circumvention, or interference.

## Four commitments

1. **Compliant, not shutdown.** Follow each platform's terms, applicable law, consent flows, rate limits, and access controls. Do not bypass paywalls, access controls, anti-abuse systems, or platform restrictions. Do not interfere with other users or systems.
2. **Transparency.** Maintain a user-owned local ledger. Every operational claim is labeled OBSERVED, MEASURED, USER_REPORTED, INFERRED, or UNKNOWN; separate claimed state from measured state. The ledger records only user-session metadata names, types, and counts. Values, cookies, tokens, message contents, identifiers, and credentials are not recorded.
3. **User-side extraction reduction.** Respect user consent, supported Global Privacy Control (GPC) signals, and opt-out outcomes. Add manual friction after repetitive engagement prompts; enforce user-defined session budgets; support user-initiated export/portability; prefer local Ollama inference and require it for work the user marks sensitive. These are local decisions and checks, not attempts to block or alter another party's systems.
4. **Own-session audit only.** Inspect only metadata the user supplies from their own current session. Report names, types, and counts. Redact values before ledgering or export. Do not collect other users' data or extract secrets.

## Executable local policy

spirit-angelus.cjs evaluates a user-supplied JSON snapshot. It has no network client, browser automation, platform connector, or capability to change another system. spirit-angelus.config.example.json is a local policy example. The evaluator returns ALLOW, PAUSE, or ABSTAIN; it never overrides a platform decision.

Copy the example JSON to a user-owned location, update consent/GPC observations and local session counts, then run:

~~~powershell
Copy-Item .\UnifiedField\SpiritAngelus\spirit-angelus.config.example.json "$env:LOCALAPPDATA\HeavenzFire\SpiritAngelus\session.json"
# Edit session.json locally; consentGranted must be deliberately set true to ALLOW.
node .\UnifiedField\SpiritAngelus\spirit-angelus.cjs --input "$env:LOCALAPPDATA\HeavenzFire\SpiritAngelus\session.json" --ledger "$env:LOCALAPPDATA\HeavenzFire\SpiritAngelus\session-ledger.jsonl" --export "$env:LOCALAPPDATA\HeavenzFire\SpiritAngelus\session-export.json"
node --test .\UnifiedField\SpiritAngelus\spirit-angelus.test.cjs
~~~

Exit code 0 means local policy ALLOW; 2 means PAUSE or ABSTAIN; 1 means invalid input or integrity failure. PAUSE means stop the user's own session and review preferences/budget. ABSTAIN means do not route sensitive work to a non-local or unavailable inference provider.

## Input contract

- preferences.consentGranted: must be explicitly true to proceed.
- preferences.optOutRequested: true pauses the user's session.
- preferences.gpcSignal: user-reported signal state. If GPC is supported and the site has not confirmed honoring it, pause. If support is unknown, surface a review reason; use available user-side privacy controls.
- budget: optional minutesUsed/maxMinutes, requestsUsed/maxRequests, and pagesUsed/maxPages. A reached limit pauses.
- loopBreaker: optional frictionEnabled, consecutivePrompts, and threshold. Reaching the threshold pauses for manual confirmation.
- sensitiveWork: when true, an available local Ollama provider is required.
- claims: each claim has an id, evidence label, claimedState, and measuredState. The report records the label and state distinction, not free-form claim text or values.
- entries: optional own-session metadata entries with name and type; values may be present in transient input but are never copied into the report, ledger, or export.

The module does not inspect browser settings, set GPC, submit opt-outs, or verify a platform's behavior on its own. The user records the observed consent/GPC/opt-out outcome; unsupported or unknown behavior remains explicitly unknown. Do not put secrets in the input file.

## Ledger and portability

The local JSONL ledger is append-only, hash-linked, integrity-checked before every append, protected by a local exclusive lock, and created with owner-only permissions where the OS supports them. Exports are sanitized JSON and are user-initiated. Back up or move these files using the user's own storage and operating-system controls. The ledger is not a claim that a platform's internal telemetry has been observed.

## Evidence labels

- OBSERVED: directly inspected in the user's own session.
- MEASURED: locally counted or tested with reproducible output.
- USER_REPORTED: supplied by the user but not independently inspected.
- INFERRED: reasoned from other evidence; not directly measured.
- UNKNOWN: evidence is unavailable or insufficient.

Do not upgrade a claim label without new evidence. This protocol reduces user-side exposure; it does not promise that all collection, profiling, or platform retention has been disabled.
