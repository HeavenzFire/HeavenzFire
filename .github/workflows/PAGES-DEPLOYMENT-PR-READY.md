# Pages deployment — PR-ready operator note

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## What this branch changes

- Replaces the prior Pages workflow that uploaded the unrelated `site/` directory.
- Checks out the repository with `submodules: false`; it does not initialize, rewrite, or remove the `planetary-mesh-global` gitlink.
- Uploads exactly `index.html`, `proof.html`, and `swarm16.mjs` from `UnifiedField/AgentHive/online/` as the Pages artifact; repository docs and test sources are excluded.
- Runs a Node built-in regression suite before artifact upload.
- Uses the existing pinned Pages configure, artifact, and deploy actions.
- Grants only the Pages deployment permissions plus read-only contents access.
- Serializes deployments with a single concurrency group.

The existing root gitlink and missing `.gitmodules` mapping remain untouched. The old branch-source Pages build and this Actions-based workflow are distinct build paths; this workflow is intended to avoid recursively resolving that gitlink.

## Required owner action after merge

**After Zach explicitly authorizes and merges this branch, Zach/Muse must switch the repository's Pages build source to GitHub Actions.** This branch does not change repository settings and does not trigger a deployment from this feature branch.

## Validation boundary

The workflow test suite checks the checked-in YAML text. A green local Node test does not prove that GitHub's Pages environment is configured, that deployment succeeded, or that the public URL is live. Those require a later owner-authorized merge, source selection, and observed deployment run.
