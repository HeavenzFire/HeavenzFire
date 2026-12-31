# HeavenzFire VS Code Web Extension v0.1

A web-only VS Code extension with one browser entry point. The extension host bundle targets WebWorker, and its small analysis worker is embedded as a Blob worker so the extension runtime emits one extension bundle.

## Runtime constraints

- The manifest exposes `browser` only; there is no Node `main` entry.
- Extension source imports only the VS Code API.
- Workspace access uses `vscode.workspace.fs`, so virtual workspaces remain supported.
- A browser Web Worker performs deterministic workspace-entry summarization.
- No `child_process`, Node filesystem, shell, network, telemetry, or credential access is used.
- The webpack build disables split chunks and runtime chunks for the extension entry.

## Build and test

```sh
npm ci
npm test
```

The test command compiles both the extension and its browser-host test runner, then runs @vscode/test-web with Chromium against the fixture workspace.

## vscode.dev verification

The @vscode/test-web run is the automated browser-host test. A separate manual sideload check on the actual vscode.dev origin is still required before claiming vscode.dev compatibility. Follow the official VS Code Web Extensions guide's local HTTPS + Cross-Origin-Resource-Policy instructions; do not publish this extension as part of this slice.

## Status

This package is an isolated prototype. No Marketplace publication or deployment is configured.
