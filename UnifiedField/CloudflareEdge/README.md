# Cloudflare Edge Contract (not deployed)

This folder defines a small, testable HTTP boundary. It is source code only:
it does not configure or deploy Cloudflare, change DNS, create account resources,
or provision secrets.

## Routes

| Route | Access | Behavior |
|---|---|---|
| `GET /health` | Public | Returns only `{ "status": "ok" }`. |
| `GET /v1/status` | Bearer token | Calls an injected read-only status reader. |
| `GET /v1/jobs/:id` | Bearer token | Calls an injected read-only job reader. |
| `POST /v1/jobs` | Bearer token | Always returns 503 until a separately reviewed, authenticated ZDH dispatch adapter exists. It never queues or starts work. |

The token is supplied by the hosting adapter at runtime; no token or secret is
committed here. Missing authentication fails closed. Unknown paths and
unsupported methods are rejected. Reader callbacks are the only injected
capabilities and must remain read-only.

## Explicit non-goals

- No Copilot or other coding-agent integration.
- No model inference, GPT routing, Ollama calls, shell, filesystem, or arbitrary
  tool execution at the edge.
- No job creation, scheduling, lease acquisition, or dispatch.
- No Cloudflare deployment, account, DNS, tunnel, Worker secret, or billing
  changes.
- A queued or accepted request must never be represented as running or as proof
  of inference.

## Local test

Run from the repository root:

```sh
node --test UnifiedField/CloudflareEdge/edge-contract.test.cjs
```

A future ZDH dispatch adapter requires a separate design and tests for
authentication, replay protection, narrow job schemas, explicit approval,
single-concurrency admission, RAM gating, and provider-backed inference receipts.
Until then, POST remains disabled.
