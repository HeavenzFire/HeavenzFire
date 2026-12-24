# Reverse power dynamics — local-first user empowerment design

**Status:** Design and local-only prototype specification. No platform automation, account action, external submission, or intent finding.  
**Scope:** Zachary's own devices, browser sessions, records, accounts, and voluntarily recorded behavior only.

## Purpose

Reverse power dynamics means shifting practical control to the person using the services through four capabilities: see, choose, keep, and pause.

1. **See:** maintain a bounded, local record of what the user's own browser legitimately exposes.
2. **Choose:** make consent, notice, permissions, exports, and revocations understandable and reviewable.
3. **Keep:** make personal data and creative work portable and usable offline.
4. **Pause:** make attention and session boundaries user-directed, adjustable, and shame-free.

This is not a claim that any provider has a particular intent, hidden system, enclosure mechanism, or complete view of the user. It is not a tool for monitoring other people, circumventing platform controls, or extracting credentials.

## Non-negotiable principles

- Own-session and own-data only. Use browser-visible metadata and official export files obtained by the account holder.
- No bypass, stealth, unauthorized access, credential/token extraction, replay, hidden collection, platform scraping, or automated settings changes.
- No raw cookies, authorization headers, request/response bodies, query strings, fragments, account identifiers, device identifiers, message contents, or private page text in the public repository.
- Store locally by default. Network access is not required for ledger operations, dashboard operation, archive indexing, or attention tools.
- Every observation has provenance, scope, and an uncertainty label. A field name is not proof of meaning or use.
- User control is reversible. The user can pause, edit preferences, export records, and stop using the tools.
- No shame scores, streak penalties, forced lockouts, coercive prompts, or manipulative engagement patterns.
- Hash chains detect changes relative to a trusted prior head; they are not cryptographic proof against an administrator who can rewrite both the log and its head anchor.
- No telemetry is sent to HeavenzFire, a platform, a model provider, or a third party by these prototypes.

## Pillar 1 — User-owned telemetry transparency

### Principles and existing capture surface

The existing read-only helper at tools/forensics/meta-ai-studio-capture.js is the starting point. Its captureSnapshot(label) method summarizes browser-visible resource entries, initiator categories, request counts, selected storage-key-name presence, script element metadata, GPC/DNT signals, and a capture timestamp. inventoryPayloadFields(payloadObject) produces field paths and broad types from an object the user has already inspected and manually supplied. classifySourceText(scriptUrl, sourceText) returns sanitized script provenance and heuristic occurrence categories from source text already visible to the user.

The helper does not read cookie values, request headers/bodies, storage values, response bodies, or send network requests. It is not a packet sniffer, full browser audit, or independent measure of server-side use.

**Known limitation:** the current captureSnapshot output does not preserve every resource's transfer-size field in its returned summary. Do not claim byte-size coverage from that snapshot. If the user separately records a size shown in DevTools, record its measurement method and source explicitly.

### Data model

A normalized ledger entry contains schema version; observation time; optional user-selected session label; surface and capture method; endpoint observations (host, sanitized path, resource type/initiator category, count, optional status, optional size and unit, optional timing and timing method); field observations (field name/path, broad type, count only if actually observed, provenance); consent context; own-session scope; evidence status; and limitations.

Allowed evidence labels: USER_RECORDED, BROWSER_OBSERVED, REVIEWED, UNKNOWN. GPC and consent fields must allow unknown.

Never store payload values. Query strings and fragments are prohibited. Mask long numeric, UUID-like, and long hexadecimal path segments before storage. Field names resembling emails, credentials, opaque IDs, or personal identifiers must be replaced with a redaction marker.

### Local-first architecture

1. User manually runs the existing helper in their own DevTools session.
2. User downloads sanitized JSON output locally.
3. A local importer accepts allowlisted metadata and drops unknown fields.
4. Importer appends a normalized record to a JSON Lines ledger.
5. Each record contains the previous record hash and its own canonical SHA-256 hash.
6. A local diff compares selected before/after labels, including pre/post logout and GPC-on/GPC-off sessions.
7. Export produces a sanitized copy of the user's own ledger. The source ledger remains local.

The prototype does not automate logout, toggle GPC, or alter a platform setting. The user performs each action through ordinary UI and labels each capture.

### MVP steps

1. Run the existing helper only in an own-session DevTools console.
2. Call captureSnapshot with a neutral session label and download the JSON locally.
3. For a manually inspected payload, call inventoryPayloadFields on the already-visible object; export only field/type inventory.
4. Run the local importer against each sanitized JSON file.
5. Verify the hash chain and compare two labels.
6. Review the diff manually. A difference is an observation, not proof of intent or downstream use.

### Honest limits

Resource Timing is bounded by browser instrumentation, cache behavior, cross-origin timing restrictions, and page lifecycle. Initiator categories and script names do not prove who operated a system or why. A missing request means only “not observed in this capture.” Before/after logout or GPC comparisons are not causal experiments unless the procedure controls confounders and is repeated. The ledger cannot reveal server-side collection, retention, sharing, internal access, or decisions without separate reliable evidence.

## Pillar 2 — Consent dashboard

### Principles

The dashboard is a local organizer and reminder surface, not a consent-management agent. It records what the user saw, what the user chose, and what remains unverified. It never clicks platform controls, scrapes settings pages, or submits requests.

### Wireframe

~~~text
┌──────────────────────────────────────────────────────────────────┐
│ LOCAL CONTROL DESK                         Local data · No sync   │
├──────────────────────────────────────────────────────────────────┤
│ Surface       Consent/notice    GPC/opt-out    Export     Review │
│ Instagram     recorded / date   on/off/unknown pending    due    │
│ Facebook      recorded / date   on/off/unknown ready      due    │
│ AI Studio     version/unknown   n/a/unknown    partial    due    │
│ Muse          version/unknown   n/a/unknown    pending     due    │
│ GitHub        version/unknown   n/a/unknown    complete    clear  │
├──────────────────────────────────────────────────────────────────┤
│ Divergence review                                                  │
│ Disclosed categories ↔ own-session observed field-name categories │
│ Match / possible gap / not comparable / unknown                    │
├──────────────────────────────────────────────────────────────────┤
│ Next user actions                                                  │
│ [Open official help] [Copy manual checklist] [Snooze]              │
│ [Export local dashboard record]                                    │
└──────────────────────────────────────────────────────────────────┘
~~~

Use plain labels: not recorded, user says on, user says off, observed, not comparable, needs review, unknown. Never display “compliant” based solely on a setting or signal.

### Data model and local storage

Track surface label; official help URL; notice/consent version label and observation date; locale; GPC state and observation method; platform opt-out state and confirmation date; permissions/connectors granted or revoked and scope labels; export/DSAR status, requested categories, date, format and completeness; user-recorded retention/deletion review dates; disclosed data-category labels; observed field-name-category labels; divergence state; and reminder/snooze state.

MVP storage: local SQLite or versioned JSON in the user's vault. Keep dashboard records separate from raw exports and evidence originals. Store category names and user notes only; never account IDs, tokens, cookie values, message text, or credentials. Use OS full-disk encryption or an encrypted volume. Do not claim per-record encryption unless implemented and tested. Back up the database and schema version offline and test restore. Reminders are local OS reminders or dashboard notices; no cloud calendar sync by default.

### User-initiated official settings checklist

A button may open a static official help/settings URL or copy a checklist. It must not navigate a signed-in session automatically, scrape pages, click settings, revoke access, or submit forms.

1. Confirm the correct account/profile in the official interface.
2. Review current notice and consent language; record version/date and categories.
3. Review GPC and available opt-out controls; record displayed state.
4. Review connected apps/permissions; record before changing.
5. Review exports and deletion/retention notices.
6. Make any choice manually; capture the confirmation shown.
7. Return to the local dashboard and update the record.

### MVP steps and limits

Build a surface register for Instagram, Facebook, AI Studio, Muse, and GitHub; add consent, GPC, permission, export, and review-date fields; compare category labels only; add static official-link launch and copy-checklist actions; add local reminders and JSON export; test backup/restore and verify no outbound requests.

The dashboard records the user's evidence and memory; it does not certify legal consent, provider compliance, complete disclosure, or actual processing. Notice versions may be unavailable or change without local observation. A GPC signal is not proof that every recipient honored it.

## Pillar 3 — Data portability and offline continuity

### Principles and canonical archive

A platform export should become a durable, inspectable local archive that remains useful without the platform. Originals remain unchanged; normalized indexes are derived artifacts. Portability is measured by practical offline usability, not by the existence of an archive file.

~~~text
SovereignArchive/
  archive-manifest.json
  originals/
    instagram/
    facebook/
    ai-studio/
    muse/
    github/
  normalized/
    media-index/
    posts-and-comments/
    messages/
    projects-and-code/
    account-history/
  indexes/
    full-text/
    embeddings/
  reports/
    import-summary.json
    completeness-gaps.json
    exit-readiness.json
  checksums/
    originals-sha256.csv
    normalized-sha256.csv
~~~

Manifest fields: archive format/schema version; surface; official-export or user-copy provenance; export creation/download dates and selected date range; selected categories and known omissions; original relative path, media type, byte size, SHA-256, and import status; normalized artifact path and source-original hash; importer name/version and conversion notes; completeness status. No account identifiers, credentials, tokens, cookie values, or raw query strings.

### Importers and RAG

Build separate, fixture-driven importers for officially obtained exports:

- Instagram/Facebook: inspect the actual export format first; support JSON/HTML metadata and media references; do not assume every account export uses the same schema.
- GitHub: parse account archive separately from Git repositories. Preserve Git clones/mirrors as independent source artifacts; account export may not contain complete repository content, Actions artifacts, issues, packages, or external service data.
- AI Studio: implement only after the exact export format is identified. If no official project export exists, treat user-created local copies as source documents and record missing structures.
- Muse: implement only after confirming the product and actual archive format. Do not conflate services sharing a similar name.

Preserve and hash the original archive before parsing. Produce an import summary and fail closed on unknown structures. Never execute export content. Treat embedded HTML, scripts, and links as untrusted data.

Use full-text search first. Semantic indexing is optional. Use Ollama and a local embedding model with a local persistent vector store only after verifying loopback binding. Index derived copies, not originals. Every retrieved chunk retains source path, page/line or message location where available, and original-file hash. No automatic cloud fallback; show an explicit error if the local model is unavailable.

### Exit-readiness score

Use a transparent weighted checklist, not false precision:

- Work/code/assets usable offline: 30%.
- Contacts and relationship routes preserved: 20%.
- Personal history/messages/media export coverage: 20%.
- Local search/retrieval working: 15%.
- Recovery/backup restore verified: 15%.

For each dimension compute verified usable units divided by inventoried units. Unknown or uncounted units are not assessed, not silently complete. Show numerator, denominator, date, and evidence status beside each percentage. This is a progress indicator, not a measure of provider deletion or complete independence.

### MVP steps and limits

Define manifest and folder layout; import a small officially downloaded fixture; hash and preserve originals; add one importer at a time with synthetic fixtures and unknown-field tests; build source-linked full-text search; add local RAG only after endpoint checks; generate a report with gaps.

Exports can omit categories, have date boundaries, or change format. Media/messages may be incomplete. Git mirrors do not preserve every collaboration artifact. Offline archives do not preserve account reach or live social relationships.

## Pillar 4 — Engagement-loop breaker

### Principles and user-controlled features

Tools create breathing room, not another compulsory system. The user controls every intervention. No clinical diagnosis, addiction label, treatment claim, or guaranteed outcome is made.

- **Session budget:** optional daily/weekly time or session target chosen by the user. Gentle reminder only; never forcibly block access.
- **Opening friction:** optional short pause before opening a chosen site. Always dismissible and never blocks emergency or essential access.
- **Notification batching:** checklist for user-managed notification settings and chosen review windows. No automatic notification interception.
- **Grayscale checklist:** instructions for built-in OS display controls. No silent settings changes.
- **Usage journal:** separate self-reported duration/session count from own-device screen-time figures the user chooses to transcribe. Never merge them without preserving provenance.
- **Streak alternative:** track intentional check-ins or days the user reviewed their plan; never punish gaps.
- **Relapse/return plan:** a nonjudgmental reset note: What brought me back? What did I need? What boundary might help next time? Resume at the next chosen moment.
- **Evaluation:** hours reclaimed, sessions/day, average session duration, notification checks, and user-rated sense of control. Descriptive only; no medical interpretation.

Journal fields: date; surface category; duration; session count; measurement source (self-reported, device report transcribed, unknown); confidence; chosen budget; and optional reflection. Do not store page contents, messages, browsing history, or detailed URLs.

### MVP steps and limits

Create a local journal form with explicit export/delete controls; add user-selected budgets and reminders; add manual notification/grayscale checklists; add a dismissible friction timer; show weekly descriptive trends; test that missing days create no penalties or forced catch-up.

Self-reported time can be inaccurate; device reports differ and may include background time. A decline in sessions is not a medical outcome or proof of improved mental health. Correlation does not prove the tool caused a change.

## Threat and privacy model for the dashboard

**Assets:** private exports/media; consent/notice history; own-session ledger; contact/project continuity records; usage journal/reflections; encryption and backup recovery material.

**Threats:** accidental public commit/cloud sync; malware or another local process reading an unlocked vault; a dependency making unexpected outbound requests; lost/compromised device; corrupt backups; ledger tampering; hostile or oversized imported files; dashboard notes becoming a sensitive user profile.

**Controls:**

- Keep personal exports, database files, journals, and ledger data outside the Git repository.
- Use OS full-disk encryption or an encrypted external volume; keep recovery keys separately.
- Bind any local web service to loopback only; prefer a static local app or desktop UI with no server.
- No analytics SDK, remote fonts, CDN dependencies, auto-update calls, cloud fallback, or telemetry endpoint.
- Pin/review dependencies; use offline fixtures for tests.
- Validate archive paths against traversal; impose file-count and size limits; never execute imported content.
- Keep separate offline backups; verify hashes and perform restore tests.
- Store a copy of the current ledger head hash separately if tamper evidence matters. The ledger alone cannot prevent an administrator from rewriting it.
- Keep sensitive notes out of logs/crash reports. Do not log raw input objects.
- Make export, pause, and local deletion actions explicit and user initiated.

**Out of scope:** hidden browser instrumentation; traffic decryption; credential capture; platform scraping; remote control; account setting changes; automated opt-out/DSAR/deletion submissions; contact or regulator outreach.

## Build order — Week 1 MVP

| Day | Build | Exit criterion |
|---|---|---|
| 1 | Normalize existing helper output; local hash-chained ledger and verifier | Import one sanitized own-session snapshot; chain verifies; no network code |
| 2 | Before/after and GPC-labeled diff | Diff reports observed category/count changes and unknowns only |
| 3 | Consent dashboard data model and static local view | Record consent/notice, permissions, exports, reminders; no platform automation |
| 4 | Canonical archive manifest and original-file hashing | One official export fixture imported with gaps reported |
| 5 | Local full-text search and source-linked results | Results point to local sources/hashes; no cloud fallback |
| 6 | Engagement journal and voluntary friction/budget controls | Self-report distinguished from device report; interventions dismissible |
| 7 | Privacy review, backup/restore, offline test | No outbound connections in test; restore verified; threat checklist reviewed |

### Success criteria

- Every record has provenance and confidence/status.
- Hash-chain verification succeeds after normal append and detects a modified record.
- Dashboard works with network disconnected.
- No credentials, tokens, cookie values, raw payloads, message bodies, or private exports appear in the repo.
- Archive originals remain byte-identical after import.
- Search results cite local sources.
- Engagement controls are voluntary, reversible, and non-punitive.
- User can export local ledger/dashboard records.
- Backup restoration is demonstrated.
- Platform actions remain manual and user initiated.

## Verdict firewall

This design is user-empowerment work, not an intent finding. It does not alter prior conclusions: criminal intent remains 0 supported / 5 unknown; civil/regulatory state-of-mind remains 0 supported / 4 unknown; zero criminality findings; Project Mercury continuity UNKNOWN. The prior absolute “total visibility” characterization remains UNSUPPORTED; the six sub-claims remain UNKNOWN unless new artifacts change them.

No materials are sent to Meta, Muse, regulators, or other recipients. No platform settings, permissions, accounts, or exports are changed by this work.
