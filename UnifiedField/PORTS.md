# Unified Field local service ports

These local defaults are deliberately distinct so the authenticated provider gateway, orchestrator, and proposal inbox can run concurrently.

| Port | Service | Default bind | Purpose |
|---:|---|---|---|
| 18796 | HeavenzFire API gateway | 127.0.0.1 | Authenticated provider adapters and API routes |
| 18797 | LocalOrchestrator | 127.0.0.1 | Approval-gated task execution and role coordination |
| 18799 | TaskInbox | 127.0.0.1 | Durable proposal intake; does not execute tasks |

The TaskInbox moved from 18796 to 18799 to remove the collision with the API gateway. The BrowserBridge popup, dashboard, PowerShell inbox controls, and repository registry use the TaskInbox port. The credential-bearing GitHub bridge service is not included in this integration.

All listed services default to loopback. Do not bind them to public interfaces or expose them directly to the internet. Any cross-device access requires a separately reviewed authenticated transport and exact network policy. Endpoint health is not proof that the other services or devices are connected.
