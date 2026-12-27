# HeavenzFire Forge — Milestone 1

Forge is the user-owned, offline-first foundation for creating, building, preserving and distributing software. This milestone is a deliberately narrow local vertical slice. It uses Git for source history and portable Git bundles for offline transfer and recovery.

## Requirements

- Node.js 20 or newer
- Git 2.30 or newer
- No npm dependencies; no account, API key, cloud service, or network connection required

## Run

```powershell
cd forge
npm test
npm start
```

Open `http://127.0.0.1:8787`. Forge binds to loopback only. Data defaults to the operating-system user data directory (Windows: LOCALAPPDATA\\HeavenzFire\\Forge; other systems: home directory\\HeavenzFire\\Forge). Set FORGE_HOME to choose another local data directory and FORGE_PORT to change the port.
## M1 workflow

1. Create a repository from the browser.
2. Edit `src/index.html` or add project text files.
3. Commit changes to its `forge/initial` branch.
4. Run the built-in `static-copy` builder. It copies `src/` to `dist/` and writes a SHA-256 manifest. It does not run project scripts or arbitrary commands.
5. Preserve the committed repository as a verified Git bundle.
6. Distribute a portable Git bundle and download it. Import it offline with `git clone <bundle> <destination>`.

Preservation and distribution require a clean working tree so the exported bundle cannot silently omit uncommitted work. Commit first.

## Offline and privacy properties

- The server uses Node.js built-ins and invokes the local Git executable only.
- No telemetry, analytics, advertising, remote fonts, CDN assets, or third-party runtime requests.
- No outbound network request is made by the M1 workflow.
- Repository data and bundles remain on the configured local disk.
- No terminal or arbitrary project-command endpoint exists.

## Security boundary

This is a single-user local service, not a hardened multi-user server. It rejects traversal, symlinks, credential-like filenames and oversized files, and binds only to loopback. Do not expose it through a tunnel or public reverse proxy. Before remote or multi-user operation, add authentication, tenant isolation, sandboxed build workers, quotas, backup/restore policy, abuse controls, and independent security review.

## M1 acceptance tests

`npm test` exercises repository creation, file editing, real Git commit, deterministic static build, bundle preservation and verification, offline clone recovery, distribution download, path/secret rejection, and absence of arbitrary command routes.

## License

License selection is unresolved. The repository currently has no root LICENSE file; do not represent this slice as publicly licensed or redistribute it as an open-source release until the project owner confirms a license and the corresponding license text and third-party notices are added.
