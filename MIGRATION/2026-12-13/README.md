# Unified Field migration intake — 2026-12-13

## Purpose

This change stages an evidence-controlled migration of Zach-directed Unified Field work into this repository. It is an intake ledger, not a claim that all listed implementations have been imported.

The source workspace itself was not mounted or exported into this execution context. Component names and reported counts are not source code. No implementation has been reconstructed from labels, and no test result has been inferred from a reported count.

## Classification

- `existing_related_code`: related files already exist on target `main`; this does not prove they are the exact requested build or that the reported metric passed.
- `external_source_candidate`: a plausible source file or branch was located in another repository; it has not been copied or adopted.
- `reported_only`: only the name or metric was supplied; source and independent evidence are missing.
- `not_found_in_target_search`: no matching source artifact was found in the inspected target-repository tree/code search. This is not proof that no copy exists elsewhere.

All counts in the packet (30, 42/42, 11/11, 236/519, 7/7, and 12 threads) remain reported, not independently verified, unless a separate exact test run and evidence reference are supplied.

## Source and attribution boundary

This inventory was prepared through the GitHub connection under Zach's direction. GitHub will record the authenticated account that creates the commits. This change does not forge author identity, rewrite existing history, or attribute code to a person who did not author it.

## Intake requirements

For each item not already represented by an exact, verified target-repository artifact, supply:

1. Original source files, preserving relative paths and file bytes.
2. A source manifest containing SHA-256 for every file.
3. Build/runtime versions and exact commands.
4. Raw test output and CI run URLs, including pass/fail/skip counts.
5. Source branch and full commit SHA, if version-controlled.
6. Dependencies, licences, generated-file status, and any secrets/configuration that must be excluded.
7. For cumulative metrics, the complete deduplicated record set and counting rules.

Do not supply credentials, API keys, cookies, or private tokens. Use redacted configuration examples and secret names only.

## Migration gate

A component may be marked migrated only after its source bytes are available, hashes are checked, destination paths are reviewed for collisions, tests are run independently, and the resulting commit SHA is recorded. Existing related files are not overwritten merely because names are similar.

No merge is included in this change.
