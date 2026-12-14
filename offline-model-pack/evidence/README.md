# Q11 evidence

Generated reports use `Q11_<UTC timestamp>_<verify|eval>.json`.

Each report records the test result, host platform, Python version, timestamp, repository, branch, and commit identifier. Set `HF_REPOSITORY`, `HF_BRANCH`, and `HF_COMMIT` before running for explicit provenance.

Do not place credentials, personal data, or model weights in this directory. Device-specific execution evidence must be captured on the actual target desktop; CI fixtures are not hardware proof.
