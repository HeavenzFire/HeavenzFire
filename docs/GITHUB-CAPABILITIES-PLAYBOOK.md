# HeavenzFire GitHub Capabilities Playbook

This branch-only playbook summarizes legitimate GitHub capabilities that can be used for HeavenzFire. It intentionally contains **names and scopes only** for secrets and credentials. It does not contain secret values, tokens, private keys, or credential material.

## Account verification snapshot

| Item | Verified observation |
|---|---|
| Account | `HeavenzFire` |
| Repository | public `HeavenzFire/HeavenzFire`; authenticated API reported admin/maintain/push/triage/pull permissions |
| GitHub CLI | authenticated through `GH_TOKEN`; scope names were not returned by the available CLI status output |
| Account plan | **UNVERIFIED**. `/user` returned no plan object/plan name |
| API core rate limit | 15,000 requests/hour; measured remaining 14,882 at verification time |
| Actions billing | **UNVERIFIED**. User billing endpoints returned `403 Resource not accessible by integration` |
| Packages/Codespaces billing | **UNVERIFIED**. Packages returned `403`; Codespaces billing endpoint returned `404` |
| Copilot billing/models | **UNVERIFIED**. Available account surfaces returned `404`/no model catalog; no premium-request or credit balance was exposed |
| GitHub Models | **RETIRED** as of July 30, 2026; the playground, catalog, inference API, and BYOK are unavailable |

## 1. GitHub Actions

### Matrix

- **What:** Runs the same job across combinations of values.
- **HeavenzFire use:** Six bounded Dots arms and a 16-role validation matrix where isolation permits it.
- **Enable/use:** UI: **Actions → select workflow → Run workflow**. YAML:
  ```yaml
  strategy:
    fail-fast: false
    max-parallel: 3
    matrix:
      arm: [uptime-fleet, proof-site, validation-shards]
  ```
- **Plan/limits:** GitHub-hosted runner minutes and storage depend on plan and account settings. Public-repository minutes and private-repository quotas differ. Exact personal-account limits are UNVERIFIED.
- **Evidence:** https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/running-variations-of-jobs-in-a-workflow

### Caching

- **What:** Reuses dependency caches between workflow runs.
- **HeavenzFire use:** Cache Node/Python dependencies for Dots and PeerLink tests.
- **Enable/use:** `actions/setup-node` or `actions/setup-python` caching, or `actions/cache` with a stable key.
- **Plan/limits:** Cache storage and eviction policies are plan/account dependent.
- **Evidence:** https://docs.github.com/en/actions/using-workflows/caching-dependencies-to-speed-up-workflows

### Artifacts

- **What:** Stores job output and evidence for later download.
- **HeavenzFire use:** Dots ledger, test output, brain-loop result, and aggregate evidence.
- **Enable/use:** `actions/upload-artifact` and `actions/download-artifact`; no secrets or raw model prompts in artifacts.
- **Dots evidence contract:** Service-arm result JSON and brain-inference summaries use separate artifact sets and download directories. Do not aggregate the brain summaries as service-arm results.
- **Plan/limits:** Retention and storage consume account allowances. Exact balance is UNVERIFIED.
- **Evidence:** https://docs.github.com/en/actions/using-workflows/storing-workflow-data-as-artifacts

### Observed Dots inference proof (2026-12-27)

- Initial run [52155880304](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52155880304), commit `64fedc9fdbf9ed2cd1435fcec3f2e70634ca4d43`, retained six service-arm artifacts with two actual `qwen2.5:0.5b` calls each (`initial` and `refinement`): **12 successful arm inferences**. Its separate brain-loop job passed with three actual Ollama calls across three iterations; the GPT task-packet ledger entry is provenance, not an inference. The run failed in aggregation because brain-summary JSON was read as an arm result.
- Follow-up run [52157973390](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52157973390), commit `75e12edaca425304a7ddd8585e09d248a3f7b162`, completed successfully. Retained artifacts independently verify six workers, 12 successful arm inferences, three additional brain-loop Ollama calls, and a six-record hash-chained aggregate ledger. The arm outcomes were 4 `PASS`, 2 `ABSTAIN`, 0 `FAIL`; 64/64 measured tests passed. Aggregate status is correctly `ABSTAIN`, not `PASS`, because two diagnostic arms abstained.
- The latest branch includes a filter that excludes `*-brain.json` from arm-result aggregation. This branch change further separates arm results and inference JSONL from brain summaries into dedicated artifact sets/directories; its end-to-end run remains pending.
- Cloud Hive run [52152953010](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52152953010) failed during connection-setting validation because `HF_PEERLINK_URL`, `HF_PEERLINK_TOKEN`, `TS_OAUTH_CLIENT_ID`, and `TS_OAUTH_SECRET` were unavailable to that run. **No PeerLink workers started.** Configure these only in the approved GitHub environment; do not place their values in repository files or logs.

### Concurrency

- **What:** Serializes or cancels overlapping workflow/workflow-group runs.
- **HeavenzFire use:** Prevent overlapping Dots dispatches and conflicting inference runs.
- **Enable/use:**
  ```yaml
  concurrency:
    group: dots-service-arms-${{ github.ref }}
    cancel-in-progress: false
  ```
- **Plan/limits:** Concurrency/job caps depend on plan and runner tier.
- **Evidence:** https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions#concurrency

### Reusable workflows

- **What:** Calls one workflow from one or more workflows.
- **HeavenzFire use:** Centralize Dots security, test, and evidence aggregation.
- **Enable/use:** Add `workflow_call` to a workflow and call it with `uses: OWNER/REPO/.github/workflows/file.yml@REF`.
- **Plan/limits:** Workflow and runner entitlements apply at the called job; exact quotas are UNVERIFIED.
- **Evidence:** https://docs.github.com/en/actions/using-workflows/reusing-workflows

### Composite actions

- **What:** Packages multiple run steps behind one local action.
- **HeavenzFire use:** Standardized repository checkout plus Dots redaction and ledger verification.
- **Enable/use:** `.github/actions/<name>/action.yml` with `runs: {using: composite, steps: [...]}`.
- **Plan/limits:** Same runner minutes as underlying steps; no separate published-model entitlement.
- **Evidence:** https://docs.github.com/en/actions/creating-actions/creating-a-composite-action

### Self-hosted runners

- **What:** Executes workflows on infrastructure you control.
- **HeavenzFire use:** Run Dots or Ollama workloads on approved local hardware.
- **Enable/use:** UI: **Repository Settings → Actions → Runners → New self-hosted runner**. Register only with repository/organization approval and least privilege.
- **Plan/limits:** Software is available to the account, but compute capacity and security depend on local hardware. Never grant public workflow write access without strong controls.
- **Evidence:** https://docs.github.com/en/actions/hosting-your-own-runners

### Environments

- **What:** Adds deployment protection, reviewers, secrets, variables, and wait rules.
- **HeavenzFire use:** Gate PeerLink and production cloud orchestration behind `production` approval.
- **Enable/use:** UI: **Repository Settings → Environments → New environment**. Workflow:
  ```yaml
  jobs:
    production:
      environment: production
  ```
- **Plan/limits:** Environment/reviewer features vary by plan and repository type.
- **Evidence:** https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment

### OIDC to cloud providers

- **What:** Exchanges short-lived GitHub-issued identity tokens for cloud credentials, avoiding stored cloud keys.
- **HeavenzFire use:** Future Azure/GCP/AWS authenticated jobs only; do not enable before provider trust policy is reviewed.
- **Enable/use:** Set workflow `permissions: id-token: write`, configure the cloud trust relationship for subject/repository claims, and request `${ACTIONS_ID_TOKEN_REQUEST_URL}`.
- **Plan/limits:** Cloud-provider terms and egress/compute charges are outside GitHub and UNVERIFIED.
- **Evidence:** https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/about-security-hardening-with-openid-connect

## 2. Codespaces

- **What:** Cloud-hosted development environment from a repository.
- **HeavenzFire use:** Reproducible Node/Python/Docker development for Dots and validation.
- **Enable/use:** Repository: **Code → Codespaces → Create codespace on branch**. Add `.devcontainer/devcontainer.json`, configure `postCreateCommand`, and use named codespace secrets/variables.
- **Secrets scoping:** Manage at user, organization, or repository scope only; expose only the secrets required for a specific task.
- **Prebuilds:** UI: **Repository Settings → Codespaces → Prebuild configuration**. Generate a branch-specific prebuild for frequently used tooling.
- **Plan/limits:** Personal storage/compute and monthly use depend on plan/billing. Exact account hours are UNVERIFIED.
- **Evidence:** https://docs.github.com/en/codespaces

## 3. GitHub Copilot

### Chat and coding agent

- **What:** Answers repository questions and can delegate bounded code changes to a coding agent.
- **HeavenzFire use:** Review/modify branch-only implementation, tests, and docs.
- **Enable/use:** GitHub.com Copilot surface or IDE Copilot Chat; assign a coding task and specify branch/acceptance criteria.
- **Plan/limits:** Plan, premium-request allowance, and extra-credit behavior are UNVERIFIED for this account.
- **Evidence:** https://docs.github.com/en/copilot

### Code review

- **What:** Requests AI-assisted review on pull requests.
- **HeavenzFire use:** Review Dots/PeerLink security boundaries and generated-ledger changes.
- **Enable/use:** Add Copilot as a reviewer or use the repository Copilot code-review setup.
- **Plan/limits:** Review availability and request consumption depend on enabled products/plan.
- **Evidence:** https://docs.github.com/en/copilot/using-github-copilot/code-review

### Custom instructions

- **What:** Repository or personal instructions guide Copilot responses and agent edits.
- **HeavenzFire use:** Reinforce branch-only, no-secret, and test-first rules.
- **Enable/use:** Add `.github/copilot-instructions.md` and optional scoped instruction files. Do not place credentials in instructions.
- **Plan/limits:** Feature availability can vary by product and plan.
- **Evidence:** https://docs.github.com/en/copilot/customizing-copilot/adding-repository-custom-instructions-for-github-copilot

### Models and credits

- **What:** Copilot model selection and premium-request/credit accounting.
- **HeavenzFire use:** UNVERIFIED for which models this account can select.
- **Enable/use:** Copilot settings or the model picker only expose models allowed by the account/organization.
- **Plan/limits:** Premium requests, AI credits, and overages were not exposed by the available account endpoints. Mark as UNVERIFIED.
- **Evidence:** https://docs.github.com/en/copilot/get-started/plans

## 4. GitHub Models / inference APIs

- **What:** GitHub Models previously offered a catalog/playground/inference API.
- **HeavenzFire use:** Do not depend on it; HeavenzFire uses local Ollama or separately governed PeerLink inference.
- **Status:** Official docs now report retirement on July 30, 2026. No inference API is available through this repository/account verification.
- **Token scopes:** No model token scope is usable while the service is retired. Do not use or invent credentials.
- **Rate limits:** UNVERIFIED and not applicable to an available account API; no account model endpoint returned a catalog.
- **Evidence:** https://docs.github.com/en/github-models

## 5. Packages, Projects, Issues, and Discussions

### Packages and GHCR

- **What:** Stores npm, Maven, NuGet, RubyGems, containers, and other package artifacts.
- **HeavenzFire use:** Publish pinned Docker/OCI images or software packages from an explicit release workflow.
- **Enable/use:** Repository/organization **Packages** page or `ghcr.io/OWNER/IMAGE:TAG`; authenticate with a fine-grained PAT or workflow `GITHUB_TOKEN` having `packages: write`.
- **Plan/limits:** Package storage and transfer quotas depend on plan/type. Exact account storage is UNVERIFIED.
- **Evidence:** https://docs.github.com/en/packages

### Projects

- **What:** Flexible project views for issues and pull requests.
- **HeavenzFire use:** Track 16-role work, Dots arms, and worker evidence.
- **Enable/use:** UI: profile/organization **Projects → New project**. Add repository issues/PRs and automate with built-in workflows, Actions, or GraphQL.
- **Plan/limits:** Project type/features depend on account/organization plan.
- **Evidence:** https://docs.github.com/en/issues/planning-and-tracking-with-projects

### Issues and Discussions automation

- **What:** Labels, assignees, sub-issues, project fields, Discussions categories, and Actions triggers.
- **HeavenzFire use:** Open bounded implementation issues and route evidence updates.
- **Enable/use:** UI: **Issue/Discussion page**, or `gh issue create`, `gh issue edit`, GraphQL mutations. This account currently reports issues disabled and discussions disabled on the repository snapshot.
- **Plan/limits:** Feature availability can vary by repository settings.
- **Evidence:** https://docs.github.com/en/issues

## 6. Security

### Code scanning and CodeQL

- **What:** Finds source-code vulnerabilities and generates alerts.
- **HeavenzFire use:** Scan Dots and workflow code before branch promotion.
- **Enable/use:** UI: **Security → Code scanning → Set up CodeQL** or add `.github/workflows/codeql.yml`.
- **Plan/limits:** Public repositories support code scanning; private-repository availability can require GitHub Advanced Security.
- **Evidence:** https://docs.github.com/en/code-security/code-scanning

### Secret scanning and push protection

- **What:** Detects exposed credentials and blocks pushes containing supported secrets.
- **HeavenzFire use:** Never commit Secret or environment values; enable push protection and partner-pattern alerts.
- **Enable/use:** UI: **Repository Settings → Advanced Security → Secret Protection**.
- **Plan/limits:** Public repository monitoring and advanced controls vary by plan/feature availability.
- **Evidence:** https://docs.github.com/en/code-security/concepts/secret-security/secret-scanning

### Dependabot alerts and updates

- **What:** Reports vulnerable dependencies and can open update PRs.
- **HeavenzFire use:** Keep Node/Python/Actions dependencies bounded and current.
- **Enable/use:** UI: **Security → Dependabot alerts** and **Settings → Advanced Security / Dependabot**.
- **Plan/limits:** Security update behavior depends on repository visibility and feature configuration.
- **Evidence:** https://docs.github.com/en/code-security/dependabot

### Branch protection and rulesets

- **What:** Requires reviews, status checks, signed commits, or restrictions before updates.
- **HeavenzFire use:** Protect `main` and require CI before changes are merged.
- **Enable/use:** UI: **Repository Settings → Rules → Rulesets** or **Branches → Add branch protection rule**.
- **Plan/limits:** Repository rulesets available by plan/visibility; organization rules may override repository settings.
- **Evidence:** https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets

### CODEOWNERS

- **What:** Requests designated owners for files/directories.
- **HeavenzFire use:** Require review for PeerLink secrets docs, workflows, Dots core, and brain code.
- **Enable/use:** Add `CODEOWNERS` in `.github/`, repository root, or `docs/` using team/user patterns.
- **Plan/limits:** Owner resolution depends on repository collaborators/organization teams.
- **Evidence:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners

## 7. Secrets and variables

- **Names only:** `HF_PEERLINK_URL`, `HF_PEERLINK_TOKEN`, `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `HF_DOTS_TOKEN`, `HF_DOTS_OWNER_PUBLIC_KEY_FILE`, `HF_PEERLINK_MODEL`, `HF_AUTONOMY_ENABLED`, `HF_AUTONOMY_KILL_SWITCH`, cloud/runtime variables used by the repository.
- **Scopes:** Organization, repository, and environment; environment secrets may require a selected environment.
- **Enable/use:** UI: **Repository/Organization Settings → Secrets and variables → Actions**.
- **CLI:** `gh secret set NAME` prompts without echoing the value; `gh variable set NAME --body VALUE` is for non-secret values.
- **Safety:** Never read, print, paste, log, artifact, or commit secret values. Masked values can still be exposed through unsafe commands; avoid shell history and third-party workflows.
- **Exact account state:** Secret names and presence are not exposed by this session. No value was read.
- **Evidence:** https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions

## 8. API, GraphQL, CLI, webhooks, Apps, and permissions

### REST and GraphQL

- **What:** Automates repository, issues, projects, actions, security, and billing where permissions permit.
- **HeavenzFire use:** Read-only health checks and narrowly scoped branch/CI automation.
- **Enable/use:**
  ```sh
  gh api /repos/HeavenzFire/HeavenzFire
  gh api graphql -f query='query { repository(owner:"HeavenzFire", name:"HeavenzFire") { name } }'
  ```
- **Plan/limits:** REST/GraphQL limits differ; observed REST core limit is 15,000/hour and GraphQL limit is 15,000 points/hour.
- **Evidence:** https://docs.github.com/en/rest and https://docs.github.com/en/graphql

### CLI

- **What:** `gh` provides authenticated GitHub operations for repositories, PRs, issues, actions, and releases.
- **HeavenzFire use:** Branch inspection, workflow runs, secret-name operations, and API queries.
- **Enable/use:** `gh auth status`, `gh repo view`, `gh workflow list`, `gh api`.
- **Plan/limits:** CLI uses API quotas and the current account/token permissions.
- **Evidence:** https://docs.github.com/en/github-cli

### Webhooks

- **What:** Sends signed events to HTTPS endpoints.
- **HeavenzFire use:** Future bounded event ingestion for Dots tasks.
- **Enable/use:** UI: **Repository Settings → Webhooks → Add webhook**; verify signatures and restrict accepted event types.
- **Plan/limits:** Delivery retries and endpoint ownership are account/application dependent.
- **Evidence:** https://docs.github.com/en/webhooks

### GitHub Apps

- **What:** Uses installed identities with repository/organization-scoped fine-grained permissions.
- **HeavenzFire use:** Prefer for production automation over broad personal tokens.
- **Enable/use:** Developer Settings → GitHub Apps → New GitHub App; configure permissions, webhooks, and installations.
- **Plan/limits:** Marketplace and installation policy apply; this session does not expose a complete app inventory.
- **Evidence:** https://docs.github.com/en/apps/creating-github-apps

### Fine-grained PATs vs `GITHUB_TOKEN`

- **What:** Fine-grained PATs target selected repositories/resources; `GITHUB_TOKEN` is workflow-scoped and has declared job permissions.
- **HeavenzFire use:** Use `GITHUB_TOKEN` for default CI, and fine-grained PAT/App credentials only for narrower external operations.
- **Enable/use:**
  ```yaml
  permissions:
    contents: read
    actions: read
  ```
- **Plan/limits:** PATs must be explicitly scoped; workflow permissions default to none unless requested and branch/workflow policies may restrict writes.
- **Evidence:** https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens

## 9. Billing and limits

| Resource | Legitimate account visibility |
|---|---|
| GitHub plan | **UNVERIFIED**; `/user` did not expose a plan name |
| Actions minutes | **UNVERIFIED**; user billing endpoint returned `403 Resource not accessible by integration` |
| Actions/artifact storage | **UNVERIFIED**; no billable usage data exposed |
| Codespaces hours/storage | **UNVERIFIED**; no billing endpoint result |
| Copilot plan/credits/premium requests | **UNVERIFIED**; no accessible account seat/usage endpoint |
| Packages storage/egress | **UNVERIFIED**; billing endpoint returned `403` |
| API quota | Verified: 15,000 core requests/hour, 15,000 GraphQL/hour, 30 search requests/hour at measurement time |

General plan and limit documentation: https://docs.github.com/en/billing

## HeavenzFire next actions

1. Enable branch rulesets for `main` and the branch-only feature path; require review and CI.
2. Add secrets only as names in repository/environment settings, verify required production environment values, and never print values.
3. Enable CodeQL, secret scanning, push protection, Dependabot, and CODEOWNERS.
4. Use the Dots Ollama CI matrix as the real-inference proof; target `qwen2.5:0.5b` and require >4 measured calls.
5. Provision each local Dots worker with a real `heavenzfire*` or smallest `qwen*` Ollama model, then run the ledgered refinement loop.
6. Add a dedicated production environment and OIDC only after a provider trust policy is approved.
7. Decide whether GHCR images should be published, with pinned digests and package storage monitoring.
8. Configure Projects/Issues automation only after repository settings explicitly enable the needed features.

## What Copilot could not verify

- The personal-account plan name.
- Exact Actions, Codespaces, Packages, or Copilot billing balances and quotas.
- Exact Copilot model catalog and premium-request allowance.
- Secret presence or secret values; only name use and scope guidance are documented.
- Availability of organization-owned seats, billing, or enterprise settings.
- Live Ollama availability on the user's Windows/local host or remote worker machines.
- PeerLink/Tailscale connection settings and online-worker capacity; the Hive run above could not proceed past required-setting validation.
- Whether provider/runner limits have changed after this snapshot.
