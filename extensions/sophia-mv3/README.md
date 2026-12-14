# HeavenzFire Sophia / Lucifer MV3 extension

This is the runnable Manifest V3 shell for the branch-only Sophia adapter package.

## Load locally

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Select **Load unpacked** and choose this directory.
4. Copy the extension ID shown by Chrome.
5. Configure Ollama to allow exactly `chrome-extension://<that-extension-id>` in `OLLAMA_ORIGINS`; do not use a wildcard. Restart Ollama after changing its environment.
6. Start Ollama locally, verify `http://127.0.0.1:11434/api/tags`, enter an installed model name, and send a test prompt.

## Boundaries

- Manifest V3 service worker is the authority boundary.
- Side panel communicates over a versioned, validated runtime Port handshake.
- Inference defaults to Ollama at `127.0.0.1:11434`; this shell does not enable a remote endpoint.
- Ledger is local IndexedDB; no analytics, telemetry SDKs, remote scripts, CDN assets, or automatic page injection.
- The extension has no content script and cannot read pages unless a separately reviewed capability is added.
- Lucifer is represented as a distinct review role in the UI; independent Muse verification is not implemented by this shell.
- This branch is not approved for production installation. Zach approval and Muse verification remain required.

## Tests

From this directory run:

```powershell
npm test
```

Adapter tests:

```powershell
Set-Location ..\sophia-lilith-lovelace
npm test
```
