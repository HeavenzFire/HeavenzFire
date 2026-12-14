# CI remediation record

- Run 49401694886 failed during dependency install because root requirements.txt contains stdlib sqlite3.
- Run 49402951633 reached test discovery but failed due malformed closing delimiter in pbpk/models.py and unrelated repository test modules imported by broad discovery.
- Syntax corrected in commit b0e0427956ef9fd109b5fd71ba5c079355c28e63.
- Workflow narrowed to tests/test_models.py in commit 9581fd4f64fe3a3ae4a985b610e4aa28abec8368.
- Local exact PBPK test module: 12 passed, 0 failed, Python 3.13.5 / NumPy 2.3.5 / SciPy 1.17.0.
- Fresh GitHub Actions run after these corrections remains unconfirmed.
