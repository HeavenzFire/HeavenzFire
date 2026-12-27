"""HeavenzFire CLI IDE terminal: zero-telemetry, RAM-aware local/cloud control surface."""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import subprocess
import sys
from pathlib import Path

BRANCH = "hardbake/local-orchestrator-dots"
RAM_GATE_MB = 3584
ROOT = Path(__file__).resolve().parents[1]
QUEUE = ROOT / "wardenclyffe_sim" / "CONTINUITY-QUOTA-QUEUE.json"


def free_ram_mb() -> int:
    class MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]
    status = MEMORYSTATUSEX()
    status.dwLength = ctypes.sizeof(status)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        raise OSError("Windows memory status unavailable")
    return int(status.ullAvailPhys // (1024 * 1024))


def read_queue() -> dict:
    return json.loads(QUEUE.read_text(encoding="utf-8"))


def route_for(free_mb: int) -> str:
    return "local" if free_mb >= RAM_GATE_MB else "cloud"


def gh_auth_ok() -> bool:
    try:
        result = subprocess.run(
            ["gh", "auth", "status", "--hostname", "github.com"],
            cwd=ROOT, capture_output=True, text=True, timeout=12,
        )
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def cloud_dispatch() -> int:
    if not gh_auth_ok():
        print("CLOUD_BLOCKED: GitHub CLI authentication is invalid or unavailable.")
        print("Reauthenticate lawfully with: gh auth login -h github.com")
        return 3
    result = subprocess.run(
        ["gh", "workflow", "run", "wardenclyffe-sim.yml", "--ref", BRANCH],
        cwd=ROOT, check=False,
    )
    return result.returncode


def status() -> int:
    free_mb = free_ram_mb()
    queue = read_queue()
    print("HEAVENZFIRE CLI IDE")
    print(f"branch={BRANCH}")
    print(f"ram_free_mb={free_mb} ram_gate_mb={RAM_GATE_MB}")
    print(f"route={route_for(free_mb)}")
    print(f"queue_status={queue.get('queue_status', 'unknown')}")
    print(f"queued_slices={len(queue.get('queued_slices', []))}")
    print("telemetry=disabled")
    return 0


def show_queue() -> int:
    queue = read_queue()
    for item in queue.get("queued_slices", []):
        print(f"{item.get('status', 'queued')}: {item.get('id', 'unnamed')} — {item.get('scope', '')}")
    return 0


def terminal() -> int:
    print("HeavenzFire CLI IDE terminal | telemetry disabled | type help")
    while True:
        try:
            command = input("hf> ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        if command in {"exit", "quit"}:
            return 0
        if command in {"", "help", "?"}:
            print("status | queue | route | cloud | help | exit")
        elif command == "status":
            status()
        elif command == "queue":
            show_queue()
        elif command == "route":
            print(route_for(free_ram_mb()))
        elif command == "cloud":
            cloud_dispatch()
        else:
            print("Unknown command. Type help.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="HeavenzFire zero-telemetry CLI IDE terminal")
    parser.add_argument("command", nargs="?", choices=("status", "queue", "route", "cloud", "terminal"), default="terminal")
    args = parser.parse_args(argv)
    return {
        "status": status, "queue": show_queue,
        "route": lambda: (print(route_for(free_ram_mb())) or 0),
        "cloud": cloud_dispatch, "terminal": terminal,
    }[args.command]()


if __name__ == "__main__":
    raise SystemExit(main())
