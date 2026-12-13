# n8n → HeavenzFire task ingress

The first executable Frankenstack runtime adapter is a small Node.js HTTP receiver. n8n posts a narrowly scoped event to the loopback service; the adapter authenticates the caller, validates a strict allowlisted schema, reserves an idempotency key durably, converts the event to a HeavenzFire packet, and hands it to an injected task callback.

It does **not** execute commands, invoke a model, create a repository patch, or approve a release.

## Run

Node.js 20 or newer:

```powershell
$env:HEAVENZFIRE_N8N_WEBHOOK_TOKEN = "<generate-at-least-32-random-characters>"
$env:HEAVENZFIRE_N8N_STATE_DIR = "C:\HeavenzFire\state\n8n-idempotency"
node .\UnifiedField\integrations\start-n8n-webhook.cjs
```

The service binds to `127.0.0.1:11821` by default. The state directory contains hashed idempotency filenames and should be backed up and protected with user-only filesystem permissions. Do not put the token in source control, workflow exports, or logs.

## n8n workflow

Configure an n8n HTTP Request node to POST to:

`http://127.0.0.1:11821/webhook/heavenzfire/tasks`

Headers:
- `Authorization: Bearer <HEAVENZFIRE_N8N_WEBHOOK_TOKEN>`
- `Content-Type: application/json`

JSON body:

```json
{
  "schema": "heavenzfire.n8n-event.v1",
  "event_id": "{{$execution.id}}",
  "idempotency_key": "{{$execution.id}}",
  "task": {
    "intent": "Run the approved repository validation suite",
    "source": "n8n-validation",
    "budget": { "tokens": 2000, "time_ms": 30000, "retries": 0 }
  }
}
```

Only `schema`, `event_id`, `idempotency_key`, and `task` are accepted. Task fields are limited to `intent`, `source`, `budget`, `risk_class`, and `scope`. Command, shell, script, URL, and arbitrary tool arguments are rejected. Scope is a bounded list of relative paths and rejects absolute paths and parent traversal.

## Response semantics

- `202`: event accepted and handed to the configured callback.
- `200`: same idempotency key and same payload was already accepted; no second handoff.
- `400`: malformed or disallowed event.
- `401`: missing or incorrect bearer token.
- `409`: key reused with different content, or previous handoff needs operator reconciliation.
- `413`: request body exceeds 64 KiB.
- `415`: request is not application/json.
- `503`: durable idempotency store or downstream handoff unavailable.

A handoff failure is recorded as `failed`; duplicate delivery does not silently repeat it. An operator must reconcile the task ledger before retrying. The file store uses atomic exclusive creation and is intended for one host/process. It is not a distributed lock service or a multi-host database.

## Security boundary

- Loopback-only binding by default.
- Remote binding requires both explicit `allowRemoteBinding` and `trustedProxyOnly` options; deployers must provide TLS and an authenticated trusted proxy themselves.
- Bearer token minimum length is 32 characters; comparison is constant-time for equal-length values.
- Request size, task intent length, identifiers, and budgets are bounded.
- Strict field allowlists reject command-shaped payloads.
- Idempotency records are created with mode 0600 and directory mode 0700 where supported.
- The callback receives a normalized `heavenzfire.packet.v1`. The supplied starter composes it with the existing `OfflineTaskJournal` through `n8n-journal-dispatcher.cjs`, recording a QUEUED task in the append-only JSONL ledger. This is task intake only: it does not start a worker or grant execution authority. The normal orchestrator authorization, budget, verification, and release policies still apply.

## Adapter API

`createN8nWebhookAdapter({ token, idempotencyStore, onTask, now?, logicalTick? })`

`createFileIdempotencyStore(directory)`

The runtime composition root supplies the existing `OfflineTaskJournal` and the `createN8nJournalDispatcher` adapter. The journal is append-only task metadata storage; worker execution remains a separate, approval-gated operation.
