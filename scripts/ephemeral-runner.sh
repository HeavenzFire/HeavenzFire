#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Never enable shell tracing: ACTIONS_RUNNER_TOKEN is a registration secret.
: "\${GITHUB_REPOSITORY_URL:?Set GITHUB_REPOSITORY_URL to https://github.com/OWNER/REPO}"
: "\${ACTIONS_RUNNER_TOKEN:?Set ACTIONS_RUNNER_TOKEN in the environment; do not pass it as an argument}"
: "\${RUNNER_NAME:=heavenzfire-ephemeral-$(hostname)-$$}"

if [[ ! -x ./config.sh || ! -x ./run.sh ]]; then
  printf '%s\n' 'Run this script from the extracted GitHub Actions runner directory.' >&2
  exit 2
fi

configured=0
cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [[ "$configured" -eq 1 && -n "\${ACTIONS_RUNNER_REMOVE_TOKEN:-}" ]]; then
    ./config.sh remove --unattended --token "$ACTIONS_RUNNER_REMOVE_TOKEN" >/dev/null 2>&1 || true
  fi
  # --ephemeral asks GitHub to remove this runner after its one job.
  exit "$status"
}
trap cleanup EXIT INT TERM

./config.sh --url "$GITHUB_REPOSITORY_URL" \
  --token "$ACTIONS_RUNNER_TOKEN" \
  --name "$RUNNER_NAME" \
  --labels self-hosted,linux,x64 \
  --ephemeral --disableupdate --unattended
configured=1

# Runner receives no token arguments. GitHub removes an ephemeral runner
# after one job; an optional removal token enables explicit trap cleanup.
./run.sh
