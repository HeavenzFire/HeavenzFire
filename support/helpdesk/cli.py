"""Command-line interface for the offline helpdesk."""
import argparse
import json
from pathlib import Path
from .store import TicketStore
from .diagnostics import build_bundle, write_bundle

def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="hf-helpdesk", description="Local-only HeavenzFire support desk")
    parser.add_argument("--store", default="~/.local/share/heavenzfire/helpdesk/tickets.jsonl")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("new")
    create.add_argument("title"); create.add_argument("description")
    create.add_argument("--priority", choices=["low", "normal", "high", "urgent"], default="normal")
    create.add_argument("--assignee", default="")
    listing = commands.add_parser("list"); listing.add_argument("--status")
    update = commands.add_parser("update"); update.add_argument("ticket_id")
    update.add_argument("--status", choices=["open", "in_progress", "waiting", "resolved", "closed"])
    update.add_argument("--priority", choices=["low", "normal", "high", "urgent"])
    update.add_argument("--assignee"); update.add_argument("--note")
    export = commands.add_parser("export"); export.add_argument("destination")
    diag = commands.add_parser("diagnostics"); diag.add_argument("destination"); diag.add_argument("--notes", default="")
    args = parser.parse_args(argv)
    if args.command == "diagnostics":
        path = write_bundle(build_bundle(extra_text=args.notes), args.destination)
        print(json.dumps({"exported": str(path), "automatic_upload": False}))
        return 0
    store = TicketStore(Path(args.store))
    if args.command == "new":
        print(json.dumps(store.create(args.title, args.description, args.priority, args.assignee), indent=2))
    elif args.command == "list":
        rows = list(store.tickets().values())
        if args.status:
            rows = [row for row in rows if row.get("status") == args.status]
        print(json.dumps(rows, indent=2))
    elif args.command == "update":
        print(json.dumps(store.update(args.ticket_id, status=args.status, priority=args.priority,
                                      assignee=args.assignee, note=args.note), indent=2))
    elif args.command == "export":
        print(json.dumps({"exported": str(store.export(args.destination))}))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
