# Testing and evidence

Run:
\`\`\`bash
python -m unittest discover -s W3-5/tests -v
python W3-5/scripts/run_reference.py
\`\`\`

The test suite exercises numerical integration, input-boundary accounting, storage depletion, uncertainty/covariance handling, decision thresholds, incomplete-boundary abstention, malformed event rejection, UTC timestamp enforcement, and append-only JSONL output.

All fixtures are synthetic. A positive synthetic fixture tests software branching only. It is not an experimental observation. CI uploads generated reference results, a SHA-256 digest, and a heavenzfire.event.v1 JSONL record. Physical validation, calibrated instrument operation, independent replication and Muse review are explicitly outside this software test.
