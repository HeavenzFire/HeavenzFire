# Q7 evidence packet

- Worker branch: worker/q7-black-swan-edge-runtime
- Pull request: https://github.com/HeavenzFire/HeavenzFire/pull/365 (draft)
- Repository: HeavenzFire/HeavenzFire
- Base commit: 66180596f89f7fa2cdbfd37a0504a210920c09c4
- CI-tested source commit: 17be0d2835a73c8f60e3a90d17df4edcf08bc202
- Scope: local-only runtime, quota scheduler, hierarchy watchers, Ollama routing, owner-authorized IoT event ingestion, local ledger.

## Validation

| Check | Command | Result |
|---|---|---|
| Unit tests | python -m unittest discover -s tests -p 'test_black_swan_edge.py' -v | PASS: 12 tests, 0 failures; push run 49403933734 and PR run 49403966531; Python 3.14.4 |
| Compile | python -m compileall -q black_swan_edge tests | PASS in both Q7 runs |
| Edge health | Invoke-RestMethod http://127.0.0.1:8766/health | Not run; no ZDH access |
| Ollama | Invoke-RestMethod http://127.0.0.1:11434/api/tags | Not run; no ZDH access |
| UnifiedField | Invoke-RestMethod http://127.0.0.1:8765/health | Not run; listener ownership must be checked |
| Physical IoT | Owner-authorized device test | Not run; no devices accessed |

CI:
- Push: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49403933734
- Pull request: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49403966531

## Desktop blockers

1. This session cannot inspect ZDH. Python version, port occupancy, Ollama model inventory and service state remain unknown.
2. Keep UnifiedField on 8765. Edge runtime defaults to 8766. Do not launch until preflight confirms 8766 is free.
3. The UnifiedField task/event forwarding contract is not confirmed; this branch records its loopback origin but does not claim forwarding integration.
4. Real provider quota values are unknown. Local admission limits are not vendor limits. Never retry, rotate credentials, create accounts, or route around provider limits.
5. Provision device HMAC keys locally from the owner's secure store; no keys are committed.
6. CI validates the source on GitHub-hosted Linux, not the owner's Windows desktop or physical IoT devices.

## PowerShell preflight

    $ErrorActionPreference = 'Stop'
    Get-Command py, python -ErrorAction SilentlyContinue | Select-Object Name, Source
    py --version
    Get-NetTCPConnection -State Listen -LocalPort 8765,8766,11434 -ErrorAction SilentlyContinue |
      Select-Object LocalAddress, LocalPort, OwningProcess
    Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort 8766 -ErrorAction SilentlyContinue).OwningProcess -ErrorAction SilentlyContinue |
      Select-Object Id, ProcessName, Path
    try { Invoke-RestMethod http://127.0.0.1:8766/health -TimeoutSec 3 } catch { $_.Exception.Message }
    try { Invoke-RestMethod http://127.0.0.1:11434/api/tags -TimeoutSec 3 } catch { $_.Exception.Message }

Keep UnifiedField on 8765. Start edge service on 8766 only after preflight.
