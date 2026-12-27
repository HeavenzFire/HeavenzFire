# Human Reach and Continuity Impact Ledger v0.1

## Purpose and reporting boundary

This local ledger counts unique pseudonymous subjects with a recorded event for a month. It supports three event classes:
- `reached`: a person received or accessed a defined project resource;
- `engaged`: a person actively used or participated in a resource or service;
- `helped`: a person received a documented useful benefit, according to a published outcome definition.

The counts are **recorded events, not independently verified impact**. A `helped` event must not be entered merely because someone viewed a page. A separate evidence review is required before public claims that an outcome was achieved.

## Privacy model

- The caller supplies a random opaque subject token, not a name, email, phone number, account ID, or government identifier.
- Each event requires an exact active consent grant for that participant token, action, data class, destination, and purpose. Consent is checked before recording.\n- The ledger stores only HMAC-SHA-256 of the token using a locally held secret.
- The secret is read from `HF_IMPACT_HMAC_KEY_B64`; it is never written to the ledger.
- Raw tokens are not persisted. Do not log command lines containing tokens.
- The HMAC reference is pseudonymous data, not anonymous data. Protect the ledger and key; access to both permits linkage.
- Keep the secret stable for the reporting period if deduplication across events is needed. Key rotation changes references and breaks cross-period deduplication.
- No demographics, precise location, contact details, or free-text notes are collected.
- Single-writer prototype; no distributed synchronization or concurrent-writer safety.

## Local use

Set a random secret of at least 32 bytes in `HF_IMPACT_HMAC_KEY_B64`, using a trusted local secret store. Do not put it in source control or shell history.

```powershell
python tools/impact_ledger.py --ledger .\private-impact\events.jsonl record --period 2026-12 --event reached --subject-token <random-opaque-token>
python tools/impact_ledger.py --ledger .\private-impact\events.jsonl report --period 2026-12
```

Use a different random opaque token for each person and create an individual consent grant/request for that exact token. The included example is synthetic only. Never derive tokens from personal identifiers. The ledger and consent records are private operational data and should not be committed to GitHub.

## Public reporting rules

Report each stage separately:
1. **Reached** — recorded unique subjects exposed to a resource.
2. **Engaged** — recorded unique subjects who actively used it.
3. **Helped** — recorded unique subjects with a defined, evidenced benefit.

Do not add these three counts together; the same person may appear in more than one stage. Publish only appropriately aggregated counts after privacy review. Disclose missing data, measurement coverage, and uncertainty. Potential reach, impressions, downloads, and projected beneficiaries are not verified people helped.

## Verification

```powershell
python -m unittest tests.test_impact_ledger -v
```

Passing tests validates the local counting and pseudonymization mechanics only; it does not prove that an event occurred or that a person benefited.
