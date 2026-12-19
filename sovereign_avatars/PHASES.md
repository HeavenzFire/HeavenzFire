# Build phases and evidence ledger

| Phase | Objective | Exit evidence | Planned tests | Run here |
|---|---|---|---:|---:|
| 1 | Scaffold/spec | Imports, static review, pytest output | 15+ | 0 |
| 2 | Build/persist Steve package once locally | Asset inventory, immutable package hash | 6 | 0 |
| 3 | Build/persist Aristotle package once locally | Asset inventory, immutable package hash | 6 | 0 |
| 4 | Flip/restore locally | Steve→Aristotle→Steve; hashes stable; generation/sculpt/rig/render counters = 0 | 10 | 0 |
| 5 | Egress and consent audit | OS-level egress capture; consent revoke test | 8 | 0 |
| 6 | Production qualification | All critical gates +1, clearances, owner go | 20+ | 0 |

No-recreate evidence must include immutable package hashes before/after repeated flips and measured zero calls to generation, sculpting, rig construction, or rendering. No-daily-limit evidence must demonstrate local owned compute and storage, repeated offline operation, no platform generation requests, and captured absence of cloud egress. A code-level absence of a quota check is design evidence only, not a deployed-system proof.
