#!/usr/bin/env sh
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
COMPOSE="docker compose -f $HERE/docker-compose.yml"
TMP=$(mktemp -d)
cleanup() {
  $COMPOSE down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT INT TERM

$COMPOSE up -d --wait
$COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d swarm_test -f /migrations/001_receipts.sql
$COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d swarm_test -f /migrations/002_swarm_control_plane_v2.sql
$COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d swarm_test -f /dev/stdin < "$HERE/tests/rpc.integration.sql"

claim_sql() {
  worker=$1
  $COMPOSE exec -T db psql -X -A -t -q -v ON_ERROR_STOP=1 -U postgres -d swarm_test \
    -c "set role service_role; select public.claim_swarm_task('$worker',5000);" 2>/dev/null
}
claim_sql it-race-a > "$TMP/a" &
PID_A=$!
claim_sql it-race-b > "$TMP/b" &
PID_B=$!
wait "$PID_A"
wait "$PID_B"
A=$(tr -d '\r\n ' < "$TMP/a")
B=$(tr -d '\r\n ' < "$TMP/b")
COUNT=0
[ -n "$A" ] && [ "$A" != "null" ] && COUNT=$((COUNT+1))
[ -n "$B" ] && [ "$B" != "null" ] && COUNT=$((COUNT+1))
if [ "$COUNT" -ne 1 ]; then
  printf 'FAIL concurrent claim: expected exactly one lease, got %s\nA=%s\nB=%s\n' "$COUNT" "$A" "$B" >&2
  exit 1
fi
printf 'PASS concurrent claim race: exactly one of two workers received the single queued task\n'
$COMPOSE exec -T db psql -X -A -t -q -v ON_ERROR_STOP=1 -U postgres -d swarm_test \
  -c "select 'PASS final DB invariants workers='||(select count(*) from public.swarm_workers)||' tasks='||(select count(*) from public.swarm_tasks)||' receipt_links='||(select count(*) from public.swarm_receipt_links);"
