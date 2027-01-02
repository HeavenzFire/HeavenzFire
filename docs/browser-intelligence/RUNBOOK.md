# Browser Intelligence Fabric

Read-only page observation in BrowserBridgeMV3 with metadata-only handoff into the local Knowledge Fabric.

Collected: origin only (no path/query/fragment), title, document readiness/visibility, storage usage/quota, IndexedDB count only, service-worker count/control state, and resource counts by initiator type with coarse aggregate timing.

Never collected: cookies, authorization headers, request/response headers or bodies, resource URLs, local/session storage values, IndexedDB names/records, CacheStorage contents, form fields, password fields, page globals, or hidden browser-profile data.

Run: load UnifiedField/BrowserBridgeMV3 as an unpacked extension; pair it with the loopback MCP server; call inspect_tab({tabId}); pass the returned JSON to Knowledge Fabric ingest_browser_observation(observation_json); retrieve with retrieve_context(query) or answer_with_citations(query).

CI uses protocol fixtures and mocked boundaries. It does not prove Chrome runtime behavior, real website observations, zero-egress, or live Qdrant/llama.cpp operation.
