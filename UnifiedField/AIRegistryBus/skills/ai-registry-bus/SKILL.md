---
name: ai-registry-bus
description: Use when importing AI/agent records, validating incoming AI Studio equations, routing Council messages, or preparing guarded branch-only GitHub syncs.
---

# HeavenzFire AI Registry Bus

Use the local MCP server configured in mcp.json. It exposes registry_import, equation_register_verify, council_bus_publish, and github_sync_plan.

## Safety
- Imports and GitHub sync plans default to dry-run.
- Never put credentials, tokens, private keys, or secret values in registry entries, equation records, logs, manifests, or tool arguments. Use environment-variable names only.
- GitHub sync refuses main/master, merges, and force-pushes. It creates a manifest only.
- Equation parsing uses a bounded arithmetic grammar and never evaluates JavaScript or arbitrary code. New AI Studio equations remain provenance-tagged; synthetic examples are test fixtures only.
