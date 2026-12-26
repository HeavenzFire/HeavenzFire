# GPT Master Chrome Extension — MVP

This is a minimal Manifest V3 side-panel client for the HeavenzFire local inference gateway.

## Current scope

- Side panel with local-only status.
- Exact loopback endpoint allowlist: `http://127.0.0.1:11800`.
- Session-scoped bearer token in `chrome.storage.session`; it is not persisted to extension local storage.
- Authenticated gateway handshake before model discovery.
- Model selection and non-streaming chat.
- No content scripts, page scraping, broad site permissions, remote scripts, cloud fallback, or telemetry.

## Gateway contract required

The extension deliberately rejects the current legacy gateway until it returns:

```json
{
  "service": "heavenzfire-ai-gateway",
  "security": {
    "auth_required": true,
    "authenticated": true
  }
}
```

The gateway must validate the bearer token on every protected route. CORS is not authentication. The legacy repository gateway remains unchanged. A separate authenticated replacement is now provided at `../gateway/server.cjs`; it proxies to the existing loopback Inference Fabric on port 11820. Do not run the legacy and GPT Master gateways on port 11800 simultaneously. The new gateway and extension tests still require execution on the target host before the connection can be called verified.

## Install for development

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked**.
4. Select this `extension` directory.
5. Open the extension side panel.

The UI can load before the gateway is ready. Pairing and inference remain unavailable until the authenticated gateway contract is implemented and verified.

## Checks

From this directory:

```powershell
npm test
npm run check
```

These commands are defined, not yet reported as executed in this remote branch. Record actual output and exact commit SHA before claiming a pass.
