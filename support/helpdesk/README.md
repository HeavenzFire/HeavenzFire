# HeavenzFire Local Helpdesk (Q18)

Standard-library-only offline support desk. No server, account, telemetry, external API, or automatic upload.

## Run from repository root

    python -m support.helpdesk.cli --help
    python -m support.helpdesk.cli new "Printer offline" "Desk printer is not responding"
    python -m support.helpdesk.cli list
    python -m support.helpdesk.cli update HF-000001 --status in_progress --note "Investigating"
    python -m support.helpdesk.cli export ./support-export.json
    python -m support.helpdesk.cli diagnostics ./diagnostics.json --notes "token=example-secret"
    python -m unittest discover -s tests -p 'test_q18_helpdesk.py' -v

Default ticket store: ~/.local/share/heavenzfire/helpdesk/tickets.jsonl. Override with --store PATH.

## Privacy model

- Ticket data stays in the selected local file. No network client or upload command exists.
- Ticket and export files use owner-only permissions (0600) where supported.
- Diagnostics contain coarse OS/Python facts and optional operator notes after common-secret redaction.
- Environment collection is opt-in and exports only presence booleans for PATH/PYTHONPATH/VIRTUAL_ENV; never values.
- Diagnostic export is explicit. Inspect before sharing. Redaction is defense-in-depth, not a guarantee that arbitrary prose is anonymous.
- No usernames, home paths, hostnames, IP addresses, process command lines, browser profiles, tokens, or environment values are collected.

## Limits

Functional local ticket ledger and CLI foundation; not yet a multi-user web UI, notification service, SLA engine, or remote support agent. Ticket IDs are sequential and intended for a single local operator; concurrent writers are not supported. Back up the store securely.
