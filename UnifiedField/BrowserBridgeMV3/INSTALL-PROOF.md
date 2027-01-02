# HeavenzFire Browser Bridge MV3 — install / reload / proof (Zachary)

Honest state: code + tests in repo. NOT proven in your Chrome until you do
these steps and the proof checks below return real tabs. No cookie/token
extraction; website sign-in stays inside your Chrome.

1. Pull branch `feat/heavenzfire-forge-platform-20261227` (one-and-done restart after).
2. Chrome → `chrome://extensions` → Developer mode ON → Load unpacked →
   select `UnifiedField\BrowserBridgeMV3`. Note the 32-char extension ID.
   (Already loaded? Click Reload on the card after pulling.)
3. Extension Options: paste a 32+ char pairing secret (same value as
   `HF_BRIDGE_TOKEN` for the server), Save.
4. Start server (visible PowerShell):
   `$env:HF_BRIDGE_TOKEN='<same secret>'; $env:HF_EXTENSION_ID='<id from step 2>'; node UnifiedField\BrowserBridgeMV3\server.cjs`
   Expect: `Browser bridge on 127.0.0.1:18796 (loopback only)`.
5. Proof (MCP tools over stdio / GPT): `list_tabs` returns your real
   HTTP(S) tabs; `read_tab` returns visible text; `open_tab` +
   `get_page_info` return title/links; `get_metrics` counters move.
   `EXTENSION_NOT_AUTHENTICATED` = secret mismatch; `EXTENSION_OFFLINE`
   = extension not loaded/reloaded or server not running.
