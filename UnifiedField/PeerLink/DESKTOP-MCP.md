# Desktop workspace tools in the HeavenzFire MCP

The desktop file-management tools are integrated into the existing workstation MCP service. No second HTTP listener, plaintext bearer token, or independent desktop agent is installed.

## Start

From the repository root in PowerShell:

```powershell
.\UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1
```

The existing service binds to `127.0.0.1:18888` and stores its bearer token using Windows DPAPI under `%LOCALAPPDATA%\HeavenzFire\state\mcp-token.dpapi`. The default starts no public tunnel. `-ExposeTunnel` is a separate explicit option for a remote client and uses an outbound third-party relay; leave it off for local-only use.

## Desktop tools

- `list_directory`: immediate child entries with type, size, and modification time.
- `get_file_info`: metadata for a regular file or directory.
- `search_files`: bounded name search (10,000 entries, depth 16, 15 seconds, 200 results maximum).
- `find_largest_files`: bounded size scan (same traversal limits, 50 results maximum).
- `create_directory`: create one directory whose parent already exists.
- `read_file` and `write_file`: existing bounded UTF-8 file tools.

Default root is the repository. `-FullProfile` expands read scope to the current Windows profile, but does not authorize writes outside the repository.

## Write boundary

File writes and directory creation require all of the following:

- The configured MCP root resolves to the actual Git repository root.
- Git reports an attached branch, not detached HEAD.
- The current branch is neither `main` nor `master`.
- The branch is rechecked immediately before the filesystem mutation.
- Target paths stay under the authorized root; `.git`, `.env`, key, token, secret, credential, and DPAPI paths are denied.

Reads reject symbolic-link escapes and hard-linked regular files. Recursive scans skip symbolic links and credential/private-key path patterns. No delete tool is exposed.

## Command execution

`run_command` remains disabled unless the MCP launcher is explicitly started with `-EnableShell`. That switch enables PowerShell as the logged-in Windows user and is a privileged capability; do not enable it for ordinary file browsing.

## Scope

The former standalone `desktop-mcp-server.cjs` on port 18991 is not included. Its file-management capability is consolidated into the existing DPAPI-protected MCP service so there is one local listener and one credential lifecycle. No GitHub CLI credentials are read or transmitted by these desktop tools.
