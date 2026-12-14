# Q1 quota-free migration pack

Status: **desktop-ready bootstrap package; host deployment not yet performed**.

## Purpose

Move routine inference and orchestration onto user-controlled local services. This pack does not evade, scrape, automate, or alter quotas or access controls on Muse, Meta, or any other provider. Third-party services are not required for the local path.

## Existing components this pack targets

| Component | Local endpoint / path | Contract |
|---|---|---|
| UnifiedField core | `http://127.0.0.1:8765` | Expected `GET /health`; the service must already exist |
| PeerLink hub | `http://127.0.0.1:18990` | Existing authenticated PeerLink; no token is copied into this pack |
| Local orchestrator | `http://127.0.0.1:18797` | Existing local orchestrator health endpoint |
| Ollama | `http://127.0.0.1:11434` | Existing Ollama API; model list read-only at `/api/tags` |
| Sophia Room | existing `UnifiedField/SophiaRoom` source | Local runtime; not a conscious person or verified human emulation |
| Evidence ledger | `UnifiedField/FieldCore/evidence-ledger.cjs` | Existing hash-chained, tamper-evident ledger |

PeerLink's existing Windows bridge starts its hub, one local inference worker, and the 16-role orchestrator. This pack deliberately reuses it rather than creating a competing service.

## Desktop install (Windows)

From a trusted clone of this repository, open PowerShell in the repository root:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\migration\quota-free\Install-BlackSwan.ps1
```

Then inspect the installed profile and run the preflight:

```powershell
.\migration\quota-free\Start-BlackSwan.ps1 -PreflightOnly
```

To start the existing PeerLink bridge explicitly:

```powershell
.\migration\quota-free\Start-BlackSwan.ps1 -StartPeerLink
```

This does not download models, create a scheduled task, install a service, change firewall defaults, open inbound ports, or run as administrator. The bridge itself persists its PeerLink token using Windows DPAPI, following its existing documented behavior.

## Default-deny egress

`egress-policy.cjs` is a deny-by-default application-level URL policy. It allows loopback HTTP only for the configured local service ports and denies all other destinations unless an exact HTTPS origin is deliberately added to the allowlist by the desktop owner. It is not a host-wide firewall and cannot constrain arbitrary programs. A separate host firewall review is required before claiming machine-wide egress denial.

## Poller and ledger

Run one bounded health sweep:

```powershell
node .\migration\quota-free\poller.cjs
```

It issues GET requests only to the configured loopback health endpoints and Ollama's local model-list endpoint. It does not submit prompts or execute jobs. Results are appended to a local ledger file under `%LOCALAPPDATA%\HeavenzFire\BlackSwan\state\`; the ledger is local, plain JSONL and tamper-evident, not tamper-proof.

## Identity and memory import

Import is manual and opt-in. Use a user-created JSON export; no browser scraping, account login, or cloud extraction is performed:

```powershell
.\migration\quota-free\Import-IdentityMemory.ps1 -InputPath 'C:\path\to\approved-export.json' -ConfirmImport
```

The accepted shape is `{ "identity": {...}, "memories": [{ "text": "...", "createdAt": "...", "source": "..." }] }`. Credentials, access tokens, private keys, passwords, cookies, and recovery codes are rejected. Review the export before import. Existing data is not overwritten without `-Force`.

## Sophia browser extension

Load `sophia-extension` as an unpacked extension at `chrome://extensions` (Developer mode → Load unpacked). It only reads local health endpoints on loopback. It does not read page content, cookies, browsing history, or transmit data externally. Extension installation is a manual desktop action.

## Tests

```powershell
node --test .\migration\quota-free\*.test.cjs
node --check .\migration\quota-free\poller.cjs
node --check .\migration\quota-free\egress-policy.cjs
```

## Exact desktop blockers / inputs Zach must supply

1. **OS/build:** confirm Windows 10/11 version and PowerShell version. Scripts target Windows PowerShell 5.1-compatible syntax.
2. **Hardware:** CPU model, RAM, GPU model, dedicated VRAM, free disk space, and whether the machine is x64. This determines feasible local model sizes and quantization; no model size is assumed.
3. **Install permissions:** confirm permission to run scripts for the current user, install Node.js if absent, and load an unpacked Chrome extension. Admin rights are not required by this pack.
4. **Model downloads:** choose an open-weight model and its source/license; approve download size and storage location. No model is downloaded automatically.
5. **Keys:** only if remote PeerLink peers are later connected, Zach must provision the PeerLink secret through the existing secure local/DPAPI flow. Never send it in chat or commit it. No Meta/Muse credentials are needed.
6. **Existing services:** confirm whether UnifiedField is already listening on 127.0.0.1:8765 and whether Ollama/PeerLink/Orchestrator are installed and healthy.
7. **Identity/memory export:** provide a reviewed, user-owned export file and confirm the exact identity/memory records to import. No third-party account scraping or automatic account migration is included.

## Honest acceptance boundary

A Git commit and passing unit tests prove only that this package is present and its isolated logic passes. They do not prove installation on ZDH, model performance, live service health, GPU compatibility, host-wide firewall enforcement, successful data import, or a working Sophia extension in Zach's browser. Those require Zach's desktop and explicit approval.


## CI evidence
The dedicated workflow is configured to run syntax checks, unit tests, and JSON manifest validation on branch pushes and pull requests. Check the Actions run attached to the latest branch commit for measured results.
