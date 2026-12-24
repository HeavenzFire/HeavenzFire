# Shared Local Task Coordination

This directory provides an opt-in, local-disk coordination point for GPT sessions
and agent processes that explicitly use the same registry path.

## Important boundary

A shared file does not automatically connect or synchronize ChatGPT conversations.
Each participating local process must call this registry and use the same absolute
`--root` directory. A hosted ChatGPT session cannot access this Windows path unless
it acts through an authorized local bridge.

The lock serializes registry mutations across processes on this Windows host.
It does not coordinate model memory, conversation context, GPU allocation, or
process lifecycles. It does not terminate or restart anything.

## Quick start (PowerShell, from QuantumLab)

```powershell
# Session A submits work
python .\coordination\shared_registry.py submit --owner gpt-session-a --title "Implement Quantum Bridge tests" --key "quantum-tests-001"

# Any session claims the next queued task
python .\coordination\shared_registry.py claim --owner gpt-session-b --lease 90

# The claimant renews its lease while working
python .\coordination\shared_registry.py heartbeat TASK_ID --owner gpt-session-b --lease 90

# The claimant completes with a JSON result
python .\coordination\shared_registry.py complete TASK_ID --owner gpt-session-b --result "{\"tests_passed\":true}"

# Inspect queue state
python .\coordination\shared_registry.py list
```

Use a stable, descriptive owner label per local session. The registry's default
storage location is `coordination\state`; override it with the same absolute
`--root` path in every participant.

## Concurrency and recovery

- A Windows byte-range file lock serializes read/modify/write transactions.
- Updates write a temporary JSON file and atomically replace `tasks.json`.
- Idempotency keys prevent duplicate submissions when callers retry.
- A task is owned by one claimant at a time; only that owner can heartbeat,
  complete, or fail it.
- Claims have leases. If a worker disappears, the next claimant requeues expired
  work and may claim it. This is at-least-once delivery: task handlers must be
  idempotent because a crashed worker may have partially performed external work.
- No background daemon is started. No network listener or cloud service is used.

## Verification

```powershell
python -m unittest discover -s coordination -v
```
