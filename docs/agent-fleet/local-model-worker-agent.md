# Local model worker agent

The worker agent is a bounded, single-task-at-a-time consumer of the
loopback orchestrator lease API. It is not a shell agent, browser agent, or
autonomous code editor.

## Start manually

Run from the repository root after the orchestrator is already running and
the required environment variables are available to the worker process:

\`node UnifiedField/LocalOrchestrator/worker-agent.cjs\`

Required:
- \`HF_ORCHESTRATOR_BEARER_TOKEN\`: the existing 32-512 character API token.
- \`HF_OLLAMA_URL\`: optional; defaults to \`http://127.0.0.1:11434\`.

Optional:
- \`HF_ORCHESTRATOR_URL\`: defaults to \`http://127.0.0.1:18797\`.
- \`HF_WORKER_ID\`: stable identity; if omitted, a host-based identity is generated.
- \`HF_WORKER_ROLE\`: defaults to \`generalist\`.
- \`HF_WORKER_MODEL\`: defaults to \`qwen2.5:0.5b\`.
- \`HF_WORKER_OUTPUT_DIR\`: defaults to the user's HeavenzFire worker-results folder.

The API and inference URLs must be HTTP loopback URLs. The worker refuses
remote hosts, credentials in URLs, redirects, and non-loopback inference
endpoints. The worker never receives an orchestrator secret through model
prompts. Do not paste tokens into source files, command history, or chat.

## Work lifecycle

1. Register a stable worker ID with the declared \`analysis\` and \`review\`
   capabilities.
2. Heartbeat while idle.
3. Claim one queued task using a short lease.
4. Call only the loopback Ollama chat API with a no-tools system prompt.
5. Write a local JSON evidence file containing the model output and its digest.
6. Complete the lease with the output SHA-256 and evidence reference.
7. Mark the result \`review_required\`; never execute or apply model output.

If a lease heartbeat fails, the worker aborts inference and does not complete
the task. The registry can then expire and safely requeue the lease within
the task's retry budget.

## Approval and capacity

The worker does not create tasks or approve them. An operator must create a
task and approve it through the orchestrator's trusted task-approval path
before queueing it for the worker.

Start one local worker only. The current host's orchestrator reports a
one-loaded-model-at-a-time policy. The worker defaults to a 1.5 GiB free-RAM
admission threshold and stays idle below it; tune this only after a measured
memory/throughput test. Do not launch a larger local worker pool until that
test demonstrates safe capacity and the operator explicitly raises the limit.

This process is manually started and stopped. It does not install itself as
a service, create a scheduled task, or persist across reboot.
