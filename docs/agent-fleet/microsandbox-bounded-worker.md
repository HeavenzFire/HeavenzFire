# MicroSandbox bounded worker execution

**Author:** Zachary Dakota Hulse a.k.a. HeavenzFire

## Scope

This milestone adds one deliberately narrow execution profile: `node-worker`. It runs one fixed, repository-owned CommonJS entrypoint against a JSON task payload in a disposable Docker container. The pilot handler is `sha256.v1`; task payloads are data and cannot select commands, modules, paths, or executable code.

## Enforced container policy

- Immutable image ID/digest required; image pulling is disabled at run time.
- Network disabled.
- Container root filesystem and staged workspace are read-only.
- Staged workspace excludes credential-like files, dependency trees, symlinks, and special files.
- Unprivileged UID/GID 65534, all Linux capabilities dropped, no-new-privileges.
- 512 MiB memory and swap, one CPU, 64-process limit.
- Bounded writable tmpfs and bounded retained stdout/stderr.
- Execution timeout and host-side workspace cleanup.
- Parent validates task identity, handler, iteration count, input digest, output schema, and output digest before accepting evidence.

## Explicit limitations

This is a deterministic synthetic compute worker, not an LLM inference worker, multi-host scheduler, or production authorization system. The existing local-model worker continues to use the loopback-only Ollama path and remains tool-free; this milestone does not claim that its model process is inside Docker. The existing G6 process pilot can now opt into Docker isolation by setting `HF_MICROSANDBOX_IMAGE` to the immutable local image ID; without that variable, its previous host-process mode remains unchanged. The sandbox profile does not provide arbitrary code execution and must not be generalized into a shell or plugin runner.

## Acceptance

The pull-request workflow builds the pinned Docker base image, captures the resulting immutable image ID, runs unit/policy tests, executes a live container test plus one bounded worker task, and then runs the existing durable G6 process pilot with two independent worker processes and four tasks routed through MicroSandbox. Mocked executor tests are not accepted as proof of live isolation.

## Non-goals

No network access, external service calls, secrets, credential mounts, repository writes from the container, autonomous merges, public publication, or production deployment.
