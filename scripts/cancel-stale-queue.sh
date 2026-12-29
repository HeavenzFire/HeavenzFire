#!/usr/bin/env bash
set -euo pipefail

REPO="${GH_REPO:-HeavenzFire/HeavenzFire}"
BRANCH="${GH_BRANCH:-hardbake/local-orchestrator-dots}"
APPLY=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --help|-h)
      echo "Usage: $0 [--apply]"
      echo "Default is dry-run. --apply cancels eligible queued/pending runs on the target branch."
      exit 0
      ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

command -v gh >/dev/null || { echo "GitHub CLI (gh) is required." >&2; exit 2; }
command -v jq >/dev/null || { echo "jq is required." >&2; exit 2; }
gh auth status >/dev/null

PROTECTED_IDS='52527517835 52151447337'
total=0
cancelled=0
failed=0

for status in queued pending; do
  endpoint="repos/$REPO/actions/runs?branch=$BRANCH&status=$status&per_page=100"
  pages="$(gh api --paginate --slurp "$endpoint")"
  while IFS=
      select((.id|tostring) as $id | ($id != "52527517835" and $id != "52151447337")) |
      select(((.name // "") + " " + (.path // "")) | test("launch|cascade"; "i") | not) |
      [.id, (.name // "unnamed"), (.head_branch // ""), (.status // "")] | @tsv
    ] | unique[]?')
  for item in "${runs[@]}"; do
    IFS=$'\t' read -r id name head status_value <<< "$item"
    [ -n "${id:-}" ] || continue
    total=$((total + 1))
    printf '%s run=%s workflow=%q branch=%q status=%s\n' "$([ "$APPLY" -eq 1 ] && echo CANCEL || echo DRY-RUN)" "$id" "$name" "$head" "$status_value"
    if [ "$APPLY" -eq 1 ]; then
      if gh api -X POST "repos/$REPO/actions/runs/$id/cancel" >/dev/null; then
        cancelled=$((cancelled + 1))
      else
        failed=$((failed + 1))
      fi
    fi
  done
done

printf 'eligible=%s cancelled=%s failed=%s mode=%s protected=%s\n' "$total" "$cancelled" "$failed" "$([ "$APPLY" -eq 1 ] && echo apply || echo dry-run)" "$PROTECTED_IDS"
[ "$failed" -eq 0 ]
\\t' read -r id name head status_value; do
    [ -n "${id:-}" ] || continue
    total=$((total + 1))
    printf '%s run=%s workflow=%q branch=%q status=%s\\n' "$([ "$APPLY" -eq 1 ] && echo CANCEL || echo DRY-RUN)" "$id" "$name" "$head" "$status_value"
    if [ "$APPLY" -eq 1 ]; then
      if gh api -X POST "repos/$REPO/actions/runs/$id/cancel" >/dev/null; then
        cancelled=$((cancelled + 1))
      else
        failed=$((failed + 1))
      fi
    fi
  done < <(printf '%s' "$pages" | jq -r '
    [ .[] | .workflow_runs[]? | select(.id != null) |
      select((.id|tostring) as $id | ($id != "52527517835" and $id != "52151447337")) |
      select(((.name // "") + " " + (.path // "")) | test("launch|cascade"; "i") | not) |
      [.id, (.name // "unnamed"), (.head_branch // ""), (.status // "")] | @tsv
    ] | unique[]?')
  for item in "${runs[@]}"; do
    IFS=$'\t' read -r id name head status_value <<< "$item"
    [ -n "${id:-}" ] || continue
    total=$((total + 1))
    printf '%s run=%s workflow=%q branch=%q status=%s\n' "$([ "$APPLY" -eq 1 ] && echo CANCEL || echo DRY-RUN)" "$id" "$name" "$head" "$status_value"
    if [ "$APPLY" -eq 1 ]; then
      if gh api -X POST "repos/$REPO/actions/runs/$id/cancel" >/dev/null; then
        cancelled=$((cancelled + 1))
      else
        failed=$((failed + 1))
      fi
    fi
  done
done

printf 'eligible=%s cancelled=%s failed=%s mode=%s protected=%s\n' "$total" "$cancelled" "$failed" "$([ "$APPLY" -eq 1 ] && echo apply || echo dry-run)" "$PROTECTED_IDS"
[ "$failed" -eq 0 ]
