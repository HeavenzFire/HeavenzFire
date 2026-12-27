# Forge M1 acceptance matrix

| ID | Acceptance | Verification |
|---|---|---|
| M1-01 | Create local repository | Real `git init`, initial branch is `forge/initial`, no remote configured |
| M1-02 | Edit files | API writes bounded UTF-8 project files under the repository only |
| M1-03 | Commit | Real Git commit and 40-character HEAD SHA |
| M1-04 | Build | `src/` copied to `dist/`; SHA-256 manifest is deterministic for identical inputs |
| M1-05 | Preserve | Git bundle created and `git bundle verify` succeeds |
| M1-06 | Recover | Clone bundle to a separate directory; commit and file contents match |
| M1-07 | Distribute | Export bundle can be downloaded byte-for-byte |
| M1-08 | Offline/privacy | No dependencies or outbound URLs; service uses only loopback and local Git |
| M1-09 | Safety | Traversal, symlinks, credential-like paths and unknown routes rejected |
| M1-10 | Scope | No arbitrary shell/build-script endpoint; no public bind |

A passing local suite proves these specific test paths only. It does not establish multi-user safety, remote hosting, sandboxed arbitrary builds, or production readiness.
