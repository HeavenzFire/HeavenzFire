# Swarm control-plane HTTP API (sandbox-direct)

Python 3.10+; install \`cryptography\` for Ed25519 receipts. This is a loopback-only sandbox control plane, not a production deployment attestation.

\`\`\`sh
python -m pip install cryptography
export HF_SWARM_API_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
python tools/swarm-control-api/server.py --host 127.0.0.1 --port 18891
\`\`\`

\`HF_SWARM_API_TOKEN\` is mandatory (minimum 32 characters); the service refuses startup without it. Never put the value in source, arguments, request bodies, receipts, or logs.

- \`POST /swarm/launch\` — bearer-authenticated; requires \`Idempotency-Key\` and JSON \`{ "workers": 64, "dots": 10000 }\`. Returns \`202\` for a new job and \`200\` for an identical replay; conflicting reuse returns \`409\`.
- \`GET /swarm/status\` — bearer-authenticated; optional \`?job_id=...\`.
- \`GET /health\` — unauthenticated readiness summary. Hosted-runner and exact production-entrypoint kill/restart gates intentionally remain \`HOLD\`; inference is disabled.

The listener rejects non-loopback bind addresses. Launch admission is bounded to 64 workers, 10,000 Dots, one active job, and 20 launches per client per rolling minute. SQLite WAL + \`synchronous=FULL\` and \`(job_id,dot_id)\` primary key enforce unique durable receipt commits. Each completed run emits an Ed25519-signed receipt; the private key exists only in process memory and is never persisted. The receipt states \`sandbox-direct-loopback-http-api\`; it does not claim production readiness. Work is deterministic local hashing only: no inference, model pulls, or external network calls.

Run tests and reproduce the measured API proof from this directory: \`python -m unittest -v test_server.py\` and \`python run_proof.py\`. \`run_proof.py\` starts the actual HTTP server on an ephemeral loopback port, launches the 64-worker / 10,000-Dot job through HTTP, polls status, verifies the Ed25519 receipt, and writes \`api-proof.json\`.
