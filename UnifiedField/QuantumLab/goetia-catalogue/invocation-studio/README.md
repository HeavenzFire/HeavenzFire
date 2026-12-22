# Invocation Studio — Experimental

A dependency-free, static browser interface for the HeavenzFire Goetia Literary Catalogue.

## Run locally (Windows / PowerShell)

From this directory:

```powershell
python -m http.server 8765
```

Open http://127.0.0.1:8765/ in a browser. Node.js is not required to run the interface. The page fetches the adjacent `registry.json` and `profiles.json` files, so it must be served over HTTP rather than opened as a `file://` URL.

## Features

- Search all 72 catalogue entries by name, rank, or literary motif.
- Filter by rank and inspect the source-indexed profile.
- Compose, edit, copy, and save a symbolic literary invocation.
- Three writing modes: reflective, poetic, and source-study.
- No third-party dependencies, analytics, remote API calls, account sign-in, or automatic persistence.

## Interpretive and safety boundary

“Invocation” is used as a literary/reflective writing mode. The interface does not summon, contact, command, bind, or dispatch supernatural beings; it makes no claims that such entities or capabilities are real. It does not include ritual procedures, coercive instructions, harmful actions, or autonomous execution. Generated text frames the selected figure as a historical-literary motif and keeps agency with the user.

## Data and provenance

The interface reads `registry.json` and `profiles.json` from this catalogue directory. The data is tied to the named 1916 de Laurence edition transcription hosted as Project Gutenberg eBook 72679. Edition and manuscript variants exist; the summaries are literary interpretations, not empirical claims.

## Status

Experimental static prototype. No deployment, production readiness, external invocation, or supernatural effect is claimed.
