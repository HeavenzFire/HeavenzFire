# AZRAEL CF-001
Local deterministic emulator and textual registry. It records 72 Goetia names
and 72 Shem HaMephorash names supplied for this build. These are records from
distinct historical/religious traditions, not supernatural entities summoned,
detected, or controlled by software.

All 144 records start in contained simulation state. Bootstrap writes one
hash-chained CONTAIN event per record plus one launch declaration. CONTAIN_ALL
logs 144 additional simulation-only events. Default-deny: shell execution and
network access are denied. API binds only to 127.0.0.1:18842.

The JSONL SHA-256 chain detects edits, deletion, reordering, and broken links.
It is not externally anchored or signed, and does not prevent a privileged
operator from rewriting the entire ledger.

Run with Node.js 20+: npm test, then npm start.
Endpoints: GET /health, GET /api/registry, GET /api/ledger/verify,
POST /api/command.
Commands: INSPECT id goetia-01; TRACE id shem-01; CONTAIN id goetia-01;
CONTAIN_ALL. All commands alter simulation state only. Spellings and ordering
are preserved; historical identification and transliterations require review.
