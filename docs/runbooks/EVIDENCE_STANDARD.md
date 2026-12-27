# Q16 Evidence Naming and Handoff Standard

## Naming convention
Use UTC timestamps and stable, non-identifying aliases:

Q16_<SCOPE>_<DEVICE-ALIAS>_<YYYYMMDDThhmmssZ>_<EVIDENCE-TYPE>_<SEQ>.<ext>

Examples:
- Q16_DESKTOP_ZDH_20261214T221500Z_PREFLIGHT_001.txt
- Q16_IOT_HUB01_20261214T222000Z_HEALTH_001.json
- Q16_SENSOR_SOIL01_20261214T222500Z_CALIBRATION_001.csv
- Q16_CI_REPO_20261214T223000Z_TESTS_001.txt

Do not put a person's name, email, exact address, MAC/serial number, precise coordinates, health values, tokens, or secrets in filenames.

## Required evidence record
Each item should include repository, branch and commit SHA (for code), device alias and versions, operator role and authorization reference (not secret material), UTC start/end, exact command/procedure and working directory, expected and actual result, exit code/status, redacted output, test scope/exclusions, artifact SHA-256 and storage location, blockers, reviewer, and review state.

## Integrity hashes

~~~powershell
Get-FileHash .\path\to\evidence.txt -Algorithm SHA256
~~~

~~~powershell
python -c "import hashlib,pathlib,sys; p=pathlib.Path(sys.argv[1]); print(hashlib.sha256(p.read_bytes()).hexdigest(), p)" .\path\to\evidence.txt
~~~

Keep original evidence immutable; create a separately named redacted copy for sharing. Store raw sensitive evidence only in the owner's approved local encrypted location, not Git.

## Suggested packet layout

~~~text
evidence/Q16/<YYYY-MM-DD>/<DEVICE-ALIAS>/
  manifest.json
  preflight.txt
  health.json
  tests.txt
  egress-review.txt
  recovery-drill.txt
  SHA256SUMS.txt
  limitations.md
~~~

Manifest fields: relative path, media type, byte size, SHA-256, capture time, and redaction status. Do not commit device logs or live operational data merely to demonstrate activity.

## Claims discipline
- SOURCE-INSPECTED: code/config read; not executed.
- STATIC-CHECKED: format/schema/lint check ran.
- UNIT-TESTED: named test command ran and result captured.
- INTEGRATION-TESTED: connected components exercised together.
- DEVICE-TESTED: named physical device exercised under supervision.
- RESTORE-TESTED: backup restored and validated.
- NOT-VERIFIED: evidence unavailable or test not run.

Never promote a claim without evidence. CI does not prove a physical device test. A successful health request does not prove sensor accuracy or actuator safety.

## Review handoff
- Builder: paths, commit, commands, outputs, known limits.
- Muse/verifier: independently reproduce checks; list findings and unresolved risks.
- Zach/owner: accept scope and residual risks; approve or reject next action.
- Integrator: record exact review state. No merge or main-branch change is implied.
