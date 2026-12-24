#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: HTAS_NETEM_LAB=1 $0 <veth-or-htas-interface> <mild|severe> <--apply|--restore>" >&2
  exit 2
}

[[ $# -eq 3 ]] || usage
iface="$1"
profile="$2"
action="$3"

if [[ ! "$iface" =~ ^(veth|htas)[A-Za-z0-9_.-]{0,12}$ ]]; then
  echo "Refusing non-lab interface name: $iface" >&2
  exit 3
fi
if [[ "${HTAS_NETEM_LAB:-}" != "1" ]]; then
  echo "Set HTAS_NETEM_LAB=1 explicitly after creating an isolated veth lab." >&2
  exit 4
fi
command -v tc >/dev/null 2>&1 || { echo "tc is required (iproute2)." >&2; exit 5; }
ip link show dev "$iface" >/dev/null 2>&1 || { echo "Interface does not exist: $iface" >&2; exit 6; }
if ! ip -details link show dev "$iface" | grep -Eiq '^[[:space:]]+veth([[:space:]]|$)'; then
  echo "Refusing interface that is not an actual veth device: $iface" >&2
  exit 9
fi

case "$action" in
  --apply)
    current="$(tc qdisc show dev "$iface" | head -n 1)"
    if [[ "$current" != qdisc\ noqueue\ 0:\ root* ]]; then
      echo "Refusing to replace non-default qdisc: $current" >&2
      exit 7
    fi
    case "$profile" in
      mild)
        sudo tc qdisc replace dev "$iface" root handle 1: netem loss 5% delay 20ms 5ms reorder 1%
        ;;
      severe)
        sudo tc qdisc replace dev "$iface" root handle 1: netem loss 15% delay 80ms 30ms reorder 5%
        ;;
      *)
        usage
        ;;
    esac
    echo "Applied $profile impairment to isolated interface $iface."
    tc qdisc show dev "$iface"
    echo "Restore with: HTAS_NETEM_LAB=1 bash $0 $iface $profile --restore"
    ;;
  --restore)
    current="$(tc qdisc show dev "$iface" | head -n 1)"
    if [[ "$current" != qdisc\ netem\ 1:\ root* ]]; then
      echo "Refusing to remove qdisc not owned by this HTAS lab script: $current" >&2
      exit 8
    fi
    sudo tc qdisc del dev "$iface" root
    echo "Restored default qdisc on $iface."
    tc qdisc show dev "$iface"
    ;;
  *)
    usage
    ;;
esac
