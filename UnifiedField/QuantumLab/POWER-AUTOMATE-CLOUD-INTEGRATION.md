# Power Automate Cloud → HeavenzFire local 16-role orchestrator

## Security boundary
This adapter accepts bounded task proposals only. It does not run shell commands, invoke the model, approve tasks, or dispatch execution. Every proposal enters the existing Unified Field inbox as `proposed/pending` with `metadata.executionAllowed=false`. A human must review and approve it through the existing approval workflow.

Do not use the legacy `hf-local-bridge.cjs` `/exec` route for cloud integration. It provides arbitrary PowerShell execution and lacks authentication.

## Local prerequisites
- Node.js 18+
- Existing task inbox listening at `127.0.0.1:18796`
- Power Automate on-premises data gateway installed and signed in on this Windows host, plus a supported custom connector/API route to the loopback service. A cloud flow cannot call `127.0.0.1` on your PC directly.

## Start (PowerShell 7)
```powershell
$root = Join-Path $env:USERPROFILE 'HeavenzFire\UnifiedField\QuantumLab'
$bytes = [byte[]]::new(32)
[Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$env:HF_PA_BRIDGE_TOKEN = [Convert]::ToBase64String($bytes)
$env:HF_PA_BRIDGE_PORT = '18798'
node (Join-Path $root 'power-automate-cloud-adapter.cjs')
```
Keep the PowerShell session open. Do not paste the token into chat, logs, a flow's plain-text body, or source control. Configure the custom connector's API-key/Bearer security using the same token through an approved secret field. If the process restarts, generate and configure a new token in both places.

## API
- `GET http://127.0.0.1:18798/health` — local health only.
- `POST http://127.0.0.1:18798/v1/proposals` — requires `Authorization: Bearer <secret>`, JSON body `{"goal":"...","taskId":"optional-id"}`. Goal max 4,000 characters. Returns proposed/pending and `executionStarted:false`.

## Cloud flow
1. Create an Instant cloud flow or automated flow using the trigger appropriate to your source.
2. Add a custom connector operation targeting `POST /v1/proposals`, with API-key/Bearer authentication and the schema in `power-automate-openapi.json`.
3. Route that connector through the on-premises data gateway on this Windows machine. Configure the connector's backend address to the machine's gateway-reachable local service according to the gateway/custom-connector deployment supported by your tenant. Do not expose port 18798 to the public internet or bind it to LAN.
4. Map only a reviewed text field into `goal`; do not pass arbitrary scripts, credentials, medical records, or unrestricted file paths.
5. Verify a test creates a pending inbox proposal only. Then review/approve it using the existing Unified Field approval UI/process.

## Not yet completed
The local adapter source is prepared, but the cloud flow/custom connector cannot be created from this Windows session without your Power Platform tenant sign-in, gateway registration, and connector permissions. No cloud connection is claimed until a real test reaches the local inbox.
