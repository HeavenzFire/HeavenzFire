# Q16 Verification Evidence — 2026-12-14

## Scope
Executable static validation for the Q16 IoT + Desktop operator runbooks. This record is limited to repository documentation, relative Markdown links/anchors, and Python script/unittest targets referenced in fenced operator command blocks.

## Source under test
- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/q16-iot-desktop-runbooks`
- Tested commit: `01a4c4a8d8fd696033f475bed714d9625d81efc7`
- Parent commit: `386830311aa3598a49936552e3c095d80054bf38`
- Pull request: [#366](https://github.com/HeavenzFire/HeavenzFire/pull/366), draft, base `main`
- Validator: `scripts/validate_runbooks.py`
- Unit tests: `tests/test_runbooks_validation.py`
- Workflow: `.github/workflows/q16-runbook-validation.yml`

## Measured CI execution
- Push run: [49405947485](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49405947485)
- Pull-request run: [49405956407](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49405956407)
- Job: `validate`
- Runner: GitHub-hosted Ubuntu; Python 3.15.2
- Unit test command: `python -m unittest tests.test_runbooks_validation -v`
- Unit tests: **7 passed, 0 failed**; measured duration 0.006s in push-run log.
- Validator command: `python scripts/validate_runbooks.py`
- Validator result: **PASS — 7 Markdown files; relative links, anchors, and documented Python targets checked.**
- Workflow job conclusion: **success**.

## Test coverage
1. Heading-anchor normalization.
2. Valid relative link and heading anchor.
3. Missing relative link target is detected.
4. Missing heading anchor is detected.
5. Existing Python script and unittest module targets are accepted.
6. Missing Python script and unittest module targets are detected.
7. External HTTPS links are ignored by local-path validation.

## Warnings and limitations
- The Actions log contains a post-job checkout cleanup warning: the repository's `.gitmodules` has no URL for submodule path `planetary-mesh-global`. The Q16 validation job and both validation steps completed successfully before this warning. This repository-level submodule cleanup issue is outside Q16 and is not represented as fixed.
- The validator statically checks repository-relative links and Python file/module targets. It does **not** execute the documented PowerShell commands, verify installed Windows executables, validate remote URLs, parse every Markdown extension, or establish device connectivity.
- Windows desktop, Ollama inference, PeerLink, Android, physical IoT sensors, BLE/LoRa radio, actuator safety, egress behavior, backup restore, and disaster-recovery drills remain **NOT VERIFIED**.
- No hardware was actuated and no device credentials or telemetry were collected.

## Governance
- Branch-only changes; no merge performed.
- Muse independent verification: **PENDING**.
- Zach owner approval: **PENDING**.
- Main branch: **UNCHANGED by this workstream**.
