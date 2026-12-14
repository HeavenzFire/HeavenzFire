# HeavenzFire self-hosted CI and signed releases

## Runner contract

Register a dedicated Linux x64 GitHub Actions runner with these labels:

- `self-hosted`
- `linux`
- `x64`
- `heavenzfire`

Use a disposable VM or ephemeral runner for every job. Do not attach this runner to a workstation containing credentials, private files, or production services. Keep the runner service unprivileged; do not mount the Docker socket; restrict outbound network access to the minimum required for GitHub Actions and dependency retrieval; destroy the worker after each job. Never run fork pull-request code on a self-hosted runner. The workflow skips fork PRs, but repository administrators must also restrict runner group access to this repository.

Install Git, Python 3.12, and the GitHub Actions runner. Register it from **Settings → Actions → Runners → New self-hosted runner** using the one-time commands GitHub displays. Do not put the registration token in source control or chat.

## Worker branch verification

Workers use isolated branches such as `feat/w7-2-self-hosted-ci-signed-releases`. Accepted prefixes are `feat/`, `worker/`, `fix/`, `chore/`, `docs/`, and `test/`. The verification script rejects `main` and `master`, rejects unclassified branches, and requires worker PRs to target `main`.

The reusable workflow `.github/workflows/worker-verify.yml` is the common gate. Other worker workflows should call it with:

```yaml
jobs:
  verify:
    uses: HeavenzFire/HeavenzFire/.github/workflows/worker-verify.yml@main
    with:
      python-version: "3.12"
```

For branch-only worker development, pin the reusable workflow to the approved integration ref only after its maintainer has reviewed it. A caller may not grant itself write permissions through this reusable workflow.

## CI checks

The gate runs the branch policy check and the repository's standard-library unittest suite. Evidence is uploaded as a run artifact with repository, ref, commit SHA, run ID, runner name, and job result. Artifact retention is 90 days. A green result is meaningful only when the runner is online and the workflow actually executes; a queued job is not a pass.

## Signed release procedure

1. Merge and approve code through the repository's normal human review process.
2. Create an annotated semantic-version tag (for example, `v1.2.3`) on the reviewed release commit.
3. Push the tag. The release workflow runs tests on the dedicated self-hosted runner.
4. It creates a source archive and SHA-256 manifest, signs the manifest with Cosign keyless OIDC, and creates a GitHub build-provenance attestation.
5. Verify the manifest signature with the bundle and the GitHub OIDC identity before consuming the archive:

```sh
cosign verify-blob --bundle SHA256SUMS.bundle \
  --certificate-identity-regexp '^https://github.com/HeavenzFire/HeavenzFire/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com SHA256SUMS
sha256sum --check SHA256SUMS
gh attestation verify HeavenzFire-v1.2.3.tar.gz --repo HeavenzFire/HeavenzFire
```

The release workflow requires GitHub Actions OIDC and attestation permissions. It does not store long-lived signing keys. Protect tag creation with repository rulesets and restrict release permissions to authorized maintainers.

## Repository administrator actions still required

- Register and enable the dedicated runner with the labels above.
- Restrict runner group access to this repository; keep fork PR execution disabled.
- Protect `main` and release tags with rulesets; require the reusable verification check and human approval.
- Confirm GitHub Actions policy permits the pinned third-party actions used by the workflows.
- Run one approved test branch and one non-production signed-tag exercise before relying on releases.

## Evidence boundaries

This change adds workflow definitions, a branch-policy validator, tests, and operating instructions. It does not register a runner, alter repository rulesets, enable branch protection, create a release, or prove a workflow passed. Those require administrator configuration and an actual runner execution.
