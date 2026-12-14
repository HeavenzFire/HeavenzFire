# W2-7 Harness Execution Record

- Run: W2-7_20261214T204700Z_594ea01
- Scope: harness self-test and harness unit regression tests only
- Execution location: isolated GPT execution runtime; not Muse and not the user's local machine
- Python command 1: `python tools/w2_7/verify.py --self-test`
- Observed exit code: 0
- Observed stdout: `SELF-TEST PASS: valid evidence accepted; missing evidence, path traversal, missing executor, and unknown status rejected; manifest valid.`
- Python command 2: `python -m unittest discover -s tests -v`
- Observed exit code: 0
- Observed test summary: `Ran 7 tests ... OK`
- Unit tests: valid PASS with evidence; PASS without evidence rejected; traversal rejected; missing executor rejected; unknown status rejected; missing evidence file rejected; duplicate manifest test IDs rejected.
- Source blob SHA-256 is not asserted here; Git blob identifiers recorded at retrieval: verify.py `7bf809e459e225843c74222e652311b8342d992e`, test_verify.py `b88d3a5bb178ebf324a78ec26174b8b97a91de55`, manifest `eb6e568354cd2efd556afdb1d58252d33aa8fb29`.
- Runtime note: the Python environment emitted an unrelated spreadsheet warmup diagnostic on stderr; the Python process returned exit code 0 and unittest reported all seven tests passing.
- Limitations: this execution validates the harness implementation and its negative controls only. It does not verify D01/D02/D03/D05/D06/D07, browser behavior, network rules, real origins, extension permissions, or independent Muse reproducibility. No production or user environment was touched.
- Verification state: GPT-side harness checks PASS; Muse independent verification NOT_RUN; Zach approval NOT_REQUESTED.
