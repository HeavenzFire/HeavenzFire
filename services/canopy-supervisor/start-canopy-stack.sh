#!/usr/bin/env bash
set -euo pipefail
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
namespace="${HF_CANOPY_NAMESPACE:-default}"
if [[ ! "$namespace" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$ ]]; then
  printf '%s\n' 'invalid_state_namespace' >&2
  exit 2
fi
state_base="${HF_CANOPY_STATE_BASE:-${XDG_STATE_HOME:-$HOME/.local/state}/heavenzfire}"
if [[ "$namespace" == "default" ]]; then
  state_root="${HF_CANOPY_STATE_DIR:-$state_base/canopy}"
else
  state_root="${HF_CANOPY_STATE_DIR:-$state_base/canopy/$namespace}"
fi
rootkeeper_root="${HF_ROOTKEEPER_STATE_DIR:-$state_base/rootkeeper-$namespace}"
mkdir -p "$state_root/logs" "$rootkeeper_root"
chmod 700 "$state_root" "$state_root/logs" "$rootkeeper_root"
export HF_CANOPY_NAMESPACE="$namespace"
export HF_CANOPY_REPO_ROOT="$repo_root"
export HF_CANOPY_STATE_DIR="$state_root"
export HF_ROOTKEEPER_STATE_DIR="$rootkeeper_root"
export HF_CANOPY_GUARDIAN_PORT="${HF_CANOPY_GUARDIAN_PORT:-18994}"
export HF_CANOPY_GUARDIAN_INTERVAL_MS="${HF_CANOPY_GUARDIAN_INTERVAL_MS:-2000}"
export HF_CANOPY_PORT="${HF_CANOPY_PORT:-18992}"
export HF_CANOPY_INTERVAL_MS="${HF_CANOPY_INTERVAL_MS:-15000}"
exec node "$repo_root/services/canopy-supervisor/guardian.cjs" --serve
