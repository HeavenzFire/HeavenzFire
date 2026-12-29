#!/usr/bin/env bash
set -euo pipefail

REPO="HeavenzFire/HeavenzFire"
LABEL="heavenzfire-ephemeral"

command -v gh >/dev/null || { echo "GitHub CLI (gh) is required." >&2; exit 2; }
command -v curl >/dev/null || { echo "curl is required." >&2; exit 2; }
command -v tar >/dev/null || { echo "tar is required." >&2; exit 2; }
command -v jq >/dev/null || { echo "jq is required." >&2; exit 2; }
gh auth status >/dev/null

os="$(uname -s)"
arch="$(uname -m)"
case "$os" in
  Linux) platform="linux" ;;
  Darwin) platform="osx" ;;
  *) echo "Unsupported OS: $os" >&2; exit 2 ;;
esac
case "$arch" in
  x86_64|amd64) runner_arch="x64" ;;
  aarch64|arm64) runner_arch="arm64" ;;
  *) echo "Unsupported architecture: $arch" >&2; exit 2 ;;
esac

release="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest)"
asset_url="$(printf '%s' "$release" | jq -r --arg p "$platform" --arg a "$runner_arch" '.assets[] | select(.name | test("^actions-runner-" + $p + "-" + $a + "-.*\\.tar\\.gz$")) | .browser_download_url' | head -n 1)"
[ -n "$asset_url" ] || { echo "No compatible official runner release asset found." >&2; exit 2; }

work="$(mktemp -d "${TMPDIR:-/tmp}/hf-ephemeral-runner.XXXXXX")"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT INT TERM
curl -fsSL "$asset_url" -o "$work/runner.tar.gz"
tar -xzf "$work/runner.tar.gz" -C "$work"
cd "$work"
if [ "$platform" = "linux" ] && [ -x "./bin/installdependencies.sh" ] && command -v sudo >/dev/null; then
  sudo ./bin/installdependencies.sh
fi

# Token comes from the existing gh credential store and is never exported or written to disk.
registration_token="$(gh api --method POST "repos/$REPO/actions/runners/registration-token" --jq .token)"
[ -n "$registration_token" ] || { echo "GitHub did not return a runner registration token." >&2; exit 2; }
./config.sh --url "https://github.com/$REPO" --token "$registration_token" --name "hf-ephemeral-$(hostname)-$$" --labels "$LABEL" --ephemeral --unattended --disableupdate
unset registration_token
echo "Ephemeral runner ready; waiting for one job (label: $LABEL)."
./run.sh
