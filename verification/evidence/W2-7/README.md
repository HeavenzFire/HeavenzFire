# W2-7 Evidence Store

Each run uses `<run-id>/<draft-id>/`. Run ID format: `W2-7_<UTC-YYYYMMDDTHHMMSSZ>_<short-commit>`.

Retain immutable raw stdout/stderr, machine-readable result JSON, environment metadata, exact source revision/hash, and SHA-256 checksums. Redact secrets before sharing; never overwrite raw originals with redacted copies. Evidence paths must remain within the run directory. A screenshot alone is not proof of an underlying security or network property.

No evidence files are committed by default if they contain environment details or user data. Store only sanitized synthetic fixtures and reports in Git. External evidence retention location and access controls must be approved separately.
