# HeavenzFire Image Studio — hosted runtime

Status: implementation added; deployment and first inference are **NOT RUN**.

## Implemented

- A Cloudflare Worker calls hosted `@cf/black-forest-labs/flux-1-schnell` through Workers AI.
- Generated JPEG bytes are written to a private R2 bucket.
- Every successful generation writes a JSON receipt with prompt, model, steps, seed, byte count and SHA-256.
- A Durable Object transactionally reserves daily inference slots and persistent storage capacity.
- The Studio stops at 50 generation reservations per UTC day, 4 MiB per image, 1,000 stored assets, or 4 GiB total reserved image storage.
- The web interface submits real inference requests, retrieves saved images, and displays recent outputs.
- Generation is disabled by default. There is no mock inference path.

## Cost and billing guard

Cloudflare documents a 10,000-Neuron daily free allocation for Workers AI on the Workers Free plan. Workers Paid usage above that allocation is billable. The 50-generation Studio cap is an application-level limit, **not** proof that an account is on the Free plan and not an account-wide billing cap.

R2 has separate account-level storage and operation allowances. The Studio's 4 GiB cap limits this app's own image storage, but cannot account for use by other buckets or services on the same Cloudflare account.

Before enabling generation, confirm in the Cloudflare dashboard:
1. The account is on the Workers Free plan.
2. Workers AI usage is within the free daily allocation.
3. R2 usage is within the free allowance, with enough remaining capacity for this Studio.
4. No paid AI Gateway or third-party provider route is configured for this Worker.

If the account is on Workers Paid or its free allowances cannot be verified, do not enable generation under the zero-spend policy. The Worker starts with `ENABLE_GENERATION = "false"` and returns HTTP 503 for generation until deliberately enabled.

Cloudflare's FLUX.1 Schnell model page documents the model ID, zero-data-retention designation, prompt/steps input and base64 JPEG output. Model terms still apply. This application does not disable or bypass provider safeguards.

## Deployment prerequisites

- Cloudflare account with Workers AI available and verified no-charge billing status.
- Wrangler authenticated to that account.
- R2 bucket creation permission.
- A securely generated random Studio bearer token (at least 32 characters).
- No token, account ID, private image or generated output committed to Git.

## First deployment

From `apps/image-studio`:

```sh
npx wrangler login
npx wrangler r2 bucket create heavenzfire-image-studio-assets
npx wrangler secret put STUDIO_API_TOKEN
npx wrangler deploy
```

The initial deployment deliberately has generation disabled. Check `/api/health`, confirm the R2 bucket and Durable Object migration are ready, then re-check Cloudflare billing and usage before changing `ENABLE_GENERATION` to `"true"` in `wrangler.toml` and deploying again.

Do not put the bearer token in browser localStorage, source code, workflow files, or logs. The UI keeps it in the active page only.

## API

- `GET /api/health` — runtime readiness and generation-lock state.
- `POST /api/generate` — bearer-authenticated real inference; accepts `prompt` (1–2048 chars), `steps` (1–4), optional integer `seed`.
- `GET /api/assets/{uuid}` — bearer-authenticated saved JPEG.
- `GET /api/receipts/{uuid}` — bearer-authenticated JSON provenance receipt.
- `GET /api/history` — bearer-authenticated latest saved receipts.

No CORS is enabled. Browser use is same-origin. The app has no external analytics or telemetry.

## Limits and known gaps

- FLUX.1 Schnell is the first hosted backend, not an unrestricted model or an unlimited service.
- The 50-slot daily counter is per Studio Worker and UTC day. It does not account for AI usage from other Workers on the same Cloudflare account.
- The 4 GiB / 1,000-asset storage cap is per Studio Worker and does not include other Cloudflare R2 usage.
- Reserved inference and storage capacity is not refunded on failure; accounting is deliberately conservative.
- The app does not yet provide deletion/export controls or multi-user identity.
- Deployment, live inference, output inspection, restore test, and real account billing verification remain **NOT RUN**.
