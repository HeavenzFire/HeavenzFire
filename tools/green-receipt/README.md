# Signed green receipt

Run from the repository root with Node.js 22:

~~~sh
node tools/green-receipt/create-receipt.cjs
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem
~~~

The generator runs the Native Core, Consensus, Spirit Runtime, mirror/capability/lease, Gemini swarm, transactional-storage, and slices A-D Node test suites; scans Spirit Runtime for private-key PEM, GitHub-token, and AWS-access-key patterns; records exact commit/tree IDs and runner environment; and signs canonical JSON with a fresh Ed25519 keypair. The private key exists only in process memory and is never written. The public key, signed receipt, and verification summary are emitted under artifacts/green-receipt.

The verifier checks the Ed25519 signature, verifies the signed commit exists in the current checkout and resolves to the signed Git tree, validates every test-group count and aggregate total, requires a passing secret scan, and proves both payload tampering and a wrong public key are rejected. Run verification from a checkout containing the receipt's exact commit.

CI uploads these files as an artifact for the exact tested commit/tree. A hosted-runner receipt is not represented as a local-workstation receipt. See docs/CI-WAY-OUT.md for act, GitLab, and owner-operated ephemeral-runner instructions.
