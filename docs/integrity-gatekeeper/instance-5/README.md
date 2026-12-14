# Integrity Gatekeeper — Instance 5

## Contents
- filters/ublock-my-filters.txt: narrow, app-scoped candidate network filters.
- hosts/telemetry-hosts.txt: optional hostname-wide blocklist; shared Statsig/Sentry/Segment hosts excluded.
- filters/do-not-block.md: protected dependency policy and risk notes.
- tests/validate_rules.py: offline static validator.
- tests/fixtures.json: positive/negative syntax and safety fixtures.

## Safety model
These rules are candidates, not evidence that a service is present or nonessential on either site. Confirm each destination in uBlock Logger. No $important is used. Generic rgstr, flush, and vitals filters remain commented out because path names alone do not identify telemetry. Do not block first-party origins, authentication, conversation, streaming, WebSocket, upload, or bootstrap traffic.

Hosts entries are hostname-wide and may break unrelated features. Install uBlock rules first; hosts entries are optional and should be added only after observed-traffic review.

## Validation
Run with Python 3.10+:
```powershell
python tests/validate_rules.py
```
This validates local text structure and safety invariants only. It does not parse uBlock's full grammar, inspect live browser requests, prove telemetry is absent, or verify ChatGPT/Muse login and streaming. Final syntax acceptance must be checked in uBlock Origin's dashboard/logger.

## Install / rollback
1. Back up uBlock's My filters and the Windows hosts file.
2. Add filters/ublock-my-filters.txt to uBlock Origin → Dashboard → My filters.
3. Apply changes; inspect Logger; test login, chat, streaming, uploads, and Muse core flows.
4. Add hosts entries only after independent hostname review.
5. Roll back by removing this filter block and restoring the hosts backup; run ipconfig /flushdns, restart the browser, and retest.
