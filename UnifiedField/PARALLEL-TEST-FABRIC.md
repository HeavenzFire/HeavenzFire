# UnifiedField Parallel Test Fabric

## Purpose

Run independent, reproducible validation lanes on isolated GitHub-hosted runners so the developer workstation is not the only test executor. This is CI parallelism, not a claim that local services, physical instruments, or private network peers are available inside hosted runners.

## Execution lanes

| Lane | Environment | Scope |
|---|---|---|
| Browser contracts | Ubuntu, Windows, macOS × Node 22/24 | Extension contract, task schema, browser task input validation |
| Browser integration | Windows + Microsoft Edge + Node 22 | Real headless Edge fixture, bounded actions, exact-origin request blocking, evidence record |
| Quantum numerical | Ubuntu + Python 3.12 | Soft-bowl numerical regression and convergence tests |
| QuantumLab | Ubuntu + Node 22 | QuantumLab/orchestrator/worker regression suites |
| FieldCore contracts | Ubuntu + Node 22 | Task inbox, policy, evidence ledger, capability and shared-task contracts |
| Distributed fabric | Ubuntu + Node 22 | PeerLink and AGQI protocol, routing, authentication and delivery contracts |
| Local orchestrator | Ubuntu + Node 22 | 16-role task orchestration, approval gate, bounded concurrency and ledger |
| PowerShell parsing | Windows PowerShell 5.1 | Parse-only validation of Windows launch and task-inbox scripts |
| Repository inventory integrity | Ubuntu + Node 22 | Reconcile 276-entry search snapshot, uniqueness, registry identities and evidence gates without executing external repositories |

The browser contract matrix has six independent cells. The additional lanes are separate jobs and may run concurrently subject to GitHub account and runner availability limits.

## Evidence

Each lane emits a test log and uploads it as a GitHub Actions artifact. Most artifacts are retained for 14 days; the repository intelligence catalog artifact is retained for 30 days. The workflow records the commit SHA through the native GitHub Actions run metadata. A green result means only that the named checks passed on that runner and commit.

## Boundaries

- Hosted runners do not have access to the developer's local Ollama, Tailscale network, private browser profiles, or physical instrumentation.
- No credentials, cookies, production secrets, or private user data belong in CI fixtures.
- Local hardware and local-model acceptance tests remain a separate self-hosted lane and must be explicitly provisioned and authenticated.
- The CI workflow has read-only repository permissions and does not deploy, publish, merge, or mutate production services.

## Repository-federation expansion

The workflow expands to 15 runner executions: six browser-contract matrix cells and nine additional jobs. It validates selected executable UnifiedField components. The separate GitHub inventory snapshot records 276 unique repositories for one paginated `user:HeavenzFire` search query; it explicitly does not prove every account repository is indexed. The snapshot currently marks all 276 entries `discovered_unreviewed`, and it does not record languages, test commands, license review, or source-inspection status.

A new read-only inventory-integrity lane validates pagination reconciliation, unique repository identities, registry component identities, and evidence descriptions for any component marked `verified`. It does **not** execute code from those 276 repositories. Before a repository enters an executable CI matrix, it must be classified by source provenance, license, language/toolchain, existing tests, permissions, secrets requirements, and whether its tests can run safely in an isolated hosted runner.

This creates a governed path to a larger federated matrix instead of blindly running unreviewed third-party or forked source.

## Live repository intelligence catalog

The catalog lane performs a fresh GitHub REST repository search for `user:HeavenzFire` on each workflow run. It records repository metadata (default branch, visibility, primary language, fork/archive state, size, topics, SPDX license metadata, timestamps and activity indicators) and preserves the returned search count, duplicate count, incomplete-results flag, and search-cap caveats.

For up to 40 relevance-ranked, non-archived, non-fork repositories, the lane inspects the recursive Git tree for build manifests, test-like paths, and GitHub Actions workflow files. It does not download source files, install dependencies, or execute repository code. Tree scans are bounded to repositories no larger than 250,000 KB and run with a concurrency limit of five.

The workflow uploads a JSON catalog and Markdown report as a 30-day artifact. A path resembling a test is classified as `test-files-detected-not-executed`; it is never reported as a passing test. A repository's reported SPDX identifier is metadata only and is not a legal license review. The catalog is discovery and triage evidence, not a security or quality certification.

The GitHub Search API is indexed and caps a query at 1,000 results. Therefore, the catalog explicitly reports the scope it received and cannot claim complete account-wide coverage if the search result is truncated, incomplete, or not indexed. The older checked-in 276-entry snapshot remains historical input to the inventory-integrity validator; the live catalog is a separate fresh artifact.
