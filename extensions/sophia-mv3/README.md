# HeavenzFire Sophia / Lucifer MV3 extension

## Load locally
1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Select **Load unpacked** and choose this directory.
4. Copy the extension ID shown by Chrome.
5. If Ollama rejects the extension origin, configure the exact origin `chrome-extension://<extension-id>` in `OLLAMA_ORIGINS`. Never use a wildcard. Restart Ollama after changing its environment.
6. Start Ollama locally, verify `http://127.0.0.1:11434/api/tags`, and enter installed model names.

## Runtime
All runtime modules are bundled under `adapters/`; no imports escape the extension root. The worker wires provider, ledger, persona, context, conversation, tool registry, Lucifer review and local lexical RAG.

## Privacy and limits
- Local Ollama only; remote inference is not enabled.
- Context attachment is explicit; text/Markdown/CSV/JSON only, max 64 KiB, hashed locally and indexed in memory. RAG is lexical, not vector search; index may reset when Chrome suspends the worker.
- Built-in note tool requires a proposal and separate approval. No shell, arbitrary filesystem or external side-effect tools.
- Lucifer uses a separately selected local model. It is a critical-review lane, not an independent verifier or Muse replacement; output is marked non-independent.
- Voice is an offline-backend stub. No browser-managed speech, remote TTS or microphone capture.
- No analytics, telemetry SDKs, remote scripts, CDN assets or automatic page injection.
- No page capture. Only explicit local file attachment.
- Branch is not approved for production; Muse verification and Zach approval remain required.

## Tests
```powershell
npm test
Set-Location ..\sophia-lilith-lovelace
npm test
```
