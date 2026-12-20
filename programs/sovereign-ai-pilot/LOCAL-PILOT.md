# Local Sovereign AI Pilot Runtime

**Status: prototype foundation; not production-ready.** This module uses synthetic documents in tests and an explicitly configured loopback inference endpoint. It does not ingest real customer data, expose an HTTP server, perform writes, or provide authentication.

## Runtime path

1. prepareDocuments validates document shape, size, and unique identifiers, then creates stable paragraph/chunk references.
2. retrievePassages performs deterministic lexical retrieval with stable tie-breaking and a configurable minimum score.
3. buildGroundedMessages serializes retrieved passages as structured, explicitly untrusted evidence.
4. createLoopbackChatClient sends one request to an explicit local model endpoint. Only localhost, 127.0.0.1, and ::1 over plain HTTP are accepted. Redirects are rejected; no remote fallback or retry is implemented.
5. validateGroundedAnswer rejects missing citations and citations that were not in the retrieved set.
6. answerLocalQuery uses the repository's deterministic ternary policy engine and abstains when evidence or citation validation fails.

## Local inference configuration

The default endpoint is http://127.0.0.1:11820, matching the Unified Inference Fabric. The model name is mandatory and has no implicit substitution. The local provider must already be running; provider errors are returned to the caller.

Example:

~~~js
import { answerLocalQuery, createLoopbackChatClient } from './src/local-pilot.mjs';

const client = createLoopbackChatClient({
  baseUrl: 'http://127.0.0.1:11820',
  model: 'heavenzfire-unified'
});

const result = await answerLocalQuery({
  documents: [
    { id: 'sample-policy', title: 'Sample policy', text: 'Synthetic test policy text.' }
  ],
  query: 'What does the sample policy say?',
  client
});
~~~

## Known limitations

- Retrieval is lexical, not semantic; no embedding model or vector database is included.
- Citation validation proves that an ID was retrieved, not that every sentence is entailed by the cited text.
- Prompt-injection resistance is not guaranteed by prompt wording; the prompt is a defense-in-depth measure and must be adversarially tested.
- The module does not implement identity, role-based access, tenant isolation, encryption at rest, document persistence, malware scanning, retention, deletion, or a user interface.
- Loopback URL validation prevents configuring an obvious remote endpoint, but it is not a substitute for OS-level egress controls, packet capture, or a sandbox.
- No customer deployment, savings, compliance, or production-security claim is made.

## Tests

From this directory:

~~~sh
npm test
npm run check
~~~

Tests use synthetic fixtures and injected fetch functions. They do not require a running inference server or external network access.
