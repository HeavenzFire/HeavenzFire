# Native Core CI way-out

This repository supports three secret-free paths for the Native Core test and
signed-receipt workflow: GitHub Actions, local Docker/act, and an owner-operated
ephemeral self-hosted runner. GitLab CI is an optional mirror. None of these
paths requires an application secret or paid service.

## 1. Local execution with act

Requirements: Git, Node.js 22, Docker Engine/Desktop running, and
[nektos/act](https://github.com/nektos/act).

From the repository root, on the exact commit to test:

~~~sh
git status --short
git rev-parse HEAD
docker info
act --version
mkdir -p artifacts/act
act push -W .github/workflows/native-core-branch-ci.yml
~~~

The checked-in .actrc selects the workflow, an Ubuntu-compatible Docker
image, amd64 containers, and artifacts/act as the artifact output directory.
No secrets or credentials are needed. The workflow's receipt job reruns the
declared suites, signs the receipt with a fresh in-memory Ed25519 key, and
writes its public key and verification summary. The private key is never
persisted. Local act artifacts are under artifacts/act; the workflow's own
receipt output is under artifacts/green-receipt in the job workspace.

If Docker is unavailable, use the same workflow commands directly from the
repository root with Node.js 22:

~~~sh
node --test UnifiedField/NativeCore/native-core.test.cjs
node --test UnifiedField/Consensus/consensus-engine.test.cjs
node --test UnifiedField/SpiritRuntime/spirit-runtime.test.cjs
node --test UnifiedField/SpiritRuntime/mirror-advanced.test.cjs UnifiedField/SpiritRuntime/capability-registry.test.cjs UnifiedField/SpiritRuntime/dot-lease-coordinator.test.cjs
node --test UnifiedField/SpiritRuntime/gemini-swarm.test.cjs
node --test UnifiedField/SpiritRuntime/durable-storage.test.cjs
node --test UnifiedField/SpiritRuntime/slices-a-d.test.cjs
node tools/green-receipt/create-receipt.cjs
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem
~~~

## 2. Zach-only ephemeral GitHub runner setup

The repository does not register, provision, or contact a runner. Zach performs
these steps on his own Linux x64 machine:

1. Open the repository on GitHub.
2. Navigate to **Settings > Actions > Runners > New self-hosted runner**.
3. Select **Linux** and **x64**. Follow GitHub's displayed download and extract
   commands in a fresh runner directory.
4. On the runner machine, export the repository URL and the one-time
   registration token GitHub just generated. Do not paste the token into chat,
   a file, a command argument, shell history, or repository content.

   ~~~sh
   export GITHUB_REPOSITORY_URL='https://github.com/HeavenzFire/HeavenzFire'
   read -rsp 'GitHub runner registration token: ' ACTIONS_RUNNER_TOKEN
   printf '\n'
   export ACTIONS_RUNNER_TOKEN
   ~~~

5. Download/copy scripts/ephemeral-runner.sh from this repository into the
   extracted runner directory, make it executable, and run it there:

   ~~~sh
   chmod 700 ./ephemeral-runner.sh
   ./ephemeral-runner.sh
   ~~~

6. To direct both Native Core jobs to this runner class, add repository variable
   NATIVE_CORE_RUNNER under **Settings > Secrets and variables > Actions >
   Variables** with the exact JSON value
   ["self-hosted","linux","x64"]. The workflow defaults to ubuntu-latest
   when this variable is absent.
7. The workflow has two sequential jobs and the runner is ephemeral (one job).
   Register a fresh runner instance for each job; two runner instances may be
   started in separate extracted runner directories. Each instance deregisters
   automatically after its assigned job. For explicit trap-time removal, set
   ACTIONS_RUNNER_REMOVE_TOKEN to a separately generated runner-removal
   token in the environment. The script never prints either token.
8. After both jobs complete, download the signed-green-receipt artifact
   from the successful Native Core workflow run and verify it as described
   below. Remove the repository variable to return to GitHub-hosted runners.

The wrapper accepts no token arguments, disables shell tracing, uses restrictive
file permissions, configures --ephemeral --disableupdate, and never writes a
token into the repository. Do not run it on a shared or untrusted machine.

## 3. GitLab CI mirror

The optional .gitlab-ci.yml runs the same seven Node test groups, the
Spirit Runtime secret-pattern scan, receipt creation, and independent receipt
verification. It needs only a standard Node 22 runner and publishes the receipt
directory as a downloadable artifact. No CI variables or secrets are required
for these offline tests. GitLab's free-tier quotas and runner availability are
controlled by GitLab and may change; this repository does not purchase or
provision runners.

## 4. Collect and verify a receipt from any runner

Download and extract the signed-green-receipt artifact (GitHub Actions),
the GitLab green-receipt job artifact, or the local
artifacts/green-receipt / artifacts/act output. From a checkout of the
exact receipt commit, place the receipt JSON and public PEM at the paths below
(or supply their actual paths):

~~~sh
node tools/green-receipt/verify-receipt.cjs artifacts/green-receipt/receipt.json artifacts/green-receipt/receipt-public.pem
~~~

Verification checks Ed25519 signature validity, that the receipt commit exists
in the checkout and resolves to the signed tree hash, that every test group is
complete and passing, that aggregate counts match group counts, and that both
tampered-payload and wrong-public-key verification are rejected. The receipt's
SHA-256 is printed by the generator and stored in
receipt-verification.json. A receipt is evidence only for its exact signed
commit and tree; a hosted-runner receipt is not a local-workstation receipt.

## Evidence limits

A cancelled, queued, pending, or runner-unassigned workflow has no successful
receipt unless a completed run actually uploaded one. Never infer passing gates
from a workflow declaration, a local source mirror, or an artifact name.
NATIVE_CORE_RUNNER is optional and owner-controlled; no runner registration
token or alternative-CI account is requested from ChatGPT.
