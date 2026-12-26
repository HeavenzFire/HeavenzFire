# HeavenzFire 144A BrowserBridge

This is a local-first integration layer for the HeavenzFire 144A task queue and a bounded browser automation runner intended to replace selected credit-metered browser-agent workflows.

## Existing 144A task queue

From Windows PowerShell 5.1:

```powershell
& "$env:USERPROFILE\HeavenzFire\UnifiedField\BrowserBridge\Start-BrowserBridge.ps1"
```

Then open http://127.0.0.1:18795/ in Edge or Chrome.

The Chrome / Edge extension is under the extension directory. Load it as an unpacked extension from the browser's extensions page with Developer mode enabled. The extension submits bounded task records to the local queue; it does not run arbitrary commands.

API endpoints include GET /health, GET /api/registry, GET /api/tasks, POST /api/tasks, POST /api/tasks/:id/plan, POST /api/tasks/:id/run, and POST /api/tasks/:id/browser-run. Execution is bounded to local-model lanes; no shell commands are executed.

## Integrated 144A browser lane

In 144A Studio's Task fabric, select a Planned or ReviewRequired task and choose Browser run (scoped). Supply:
- One starting HTTP(S) URL without credentials, query strings, or fragments.
- An exact comma-separated origin allowlist (scheme, host, and port); wildcards are rejected.
- A bounded JSON action list (click, fill, waitForText) and assertion list (textEquals, titleEquals, pathEquals).
- A one-run confirmation.

The API accepts browser runs only for Planned or ReviewRequired tasks and requires approved: true. It records the browser result and audit events on the original 144A task. Actions are capped at 30, assertions at 30, allowed origins at 20, fill values at 2,000 characters, and per-operation timeouts at 20 seconds.

The runner uses a fresh isolated temporary Edge profile, not the user's logged-in browser profile. Only exact allowlisted origins receive page requests; other origins and popups are blocked. This makes the same runner reusable across public sites while retaining per-task site boundaries. It does not silently inject into every tab, reuse saved passwords, solve CAPTCHA/MFA, or perform arbitrary downloads/uploads. Include a site's required first-party/CDN origins explicitly when needed; do not broaden the list to wildcards.

## Local browser automation replacement

The integrated browser-task-runner.cjs module uses Microsoft Edge plus the open-source puppeteer-core library to run bounded tasks without a paid browser-agent API or credit wallet. It is a local-first automation lane, not a universal replacement for every hosted agent feature.

### Install and test

From this directory, with Node.js 20.18+ and Microsoft Edge installed:

```powershell
npm ci
npm test
```

The integration test starts a temporary local fixture, clicks a button, checks page title/path/text, and confirms that a request to an unlisted host is blocked.

### Run a task

```powershell
node .\browser-task-runner.cjs .\my-task.json
```

A task contains an ID, a starting URL, exact allowed origins (scheme, hostname, and port), bounded actions (click, fill, waitForText), assertions (textEquals, titleEquals, pathEquals), and a timeout capped at 20 seconds. Initial URLs containing credentials, query strings, or fragments are rejected. The runner creates an isolated temporary browser profile, intercepts page requests, blocks unlisted origins, closes popups, writes redacted JSONL outcome evidence, and removes the temporary profile after the run.

### Security and current limitations

- Keep this runner for controlled, approved tasks; do not supply passwords, session cookies, private keys, or other secrets as task values.
- The allowlist is an exact origin list including scheme and port, not a per-path authorization system. Use dedicated test accounts and least-privilege access for authenticated sites.
- Browser page requests are intercepted and background browser networking is disabled; this does not claim to control networking by other applications on the computer.
- Only a small deterministic action set is supported. CAPTCHA, MFA, arbitrary downloads, file uploads, complex SPA interactions, and third-party site compatibility are not yet accepted.
- Do not disable a paid service for a workflow until that workflow has passed its own acceptance tests and rollback is documented.
- The runner code is MIT-licensed; puppeteer-core is Apache-2.0. Recheck transitive licenses when updating dependencies.

## Network boundary

The 144A server binds only to 127.0.0.1. It is not an internet server and is not reachable from Android over the LAN. Do not bind it to 0.0.0.0 to work around this limitation. Remote access requires a separately authenticated private tunnel and per-device identity.

## Persistent Chrome automation worker

The bridge starts chrome-automation-worker.cjs as a detached local process. It launches a visible Google Chrome instance with a dedicated profile at %LOCALAPPDATA%\HeavenzFire\144A-BrowserProfiles\AutonomousWorker, keeps the 144A page open, and polls the existing %USERPROFILE%\HeavenzFire\144A\tasks store for approved browser jobs. A PID lock prevents duplicate workers. Jobs marked Running when the worker restarts are recovered to Queued; the task JSON is the durable queue and result record.

### Read-only job contract

Submit a job to POST http://127.0.0.1:18795/api/automation/jobs from the local 144A origin. The request must include approved=true for that specific job, a title, a goal, and a browserTask with an exact allowedOrigins list. Persistent worker actions are deliberately limited to navigate, waitForText, and extractText. Clicks, form fills, submissions, purchases, posts, messages, arbitrary JavaScript, and shell execution are not available in this autonomous lane.

Example request body:

    {
      "approved": true,
      "title": "Read public project documentation",
      "goal": "Extract the main page text and verify the page title.",
      "browserTask": {
        "url": "https://example.com/",
        "allowedOrigins": ["https://example.com"],
        "timeoutMs": 10000,
        "actions": [
          { "type": "extractText", "selector": "body", "maxChars": 4000 }
        ],
        "assertions": [
          { "type": "titleEquals", "expected": "Example Domain" }
        ]
      }
    }

The worker records extracted text, final URL, title, assertion results, timestamps, and task events in the task JSON; runner evidence is appended to browser-runner-evidence.jsonl. GET /api/automation/status reports worker state. GET /health includes browserWorker.

The Chrome profile is intentionally separate from the user's personal Chrome profile. It does not silently reuse saved passwords, cookies, or signed-in sessions. Exact-origin request interception limits page resources to the origins approved for that job. Jobs finish in ReviewRequired; a passing browser assertion is evidence of the specified page state, not proof that a larger research conclusion is correct.

### Start and verify

Run Start-BrowserBridge.ps1. Confirm /health reports browserWorker: running and /api/automation/status reports the worker PID and dedicated profile. Submit one approved read-only job and verify the corresponding task JSON reaches browserAutomation.status: PASS or an explicit FAIL. The worker and browser are local processes; they do not continue if Windows shuts down.


### Logon persistence

A current-user Startup-folder command file, HeavenzFire-144A-BrowserBridge.cmd, is installed at %APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup. It starts Start-BrowserBridge.ps1 at user logon; the bridge starts the persistent Chrome worker. It does not run as SYSTEM, elevate privileges, or access another user's profile. Reinstall with Install-HeavenzFireBrowserWorker-Autostart.ps1; remove the .cmd file from Startup to disable. The machine and user session must be running; this is not cloud execution.


The bridge serves %USERPROFILE%\HeavenzFire\HeavenzFire-144A-Tasker.html when present; otherwise it serves the repository-local HeavenzFire-144A-Tasker.html. The included tasker uses the persistent Chrome job endpoint and displays live worker status.
## HeavenzFire panel inside Chrome DevTools (F12)

The Manifest V3 extension now adds a **HeavenzFire** panel to Chrome DevTools. Load this folder as an unpacked extension, click its toolbar action once on the target tab to grant the user-gesture-scoped `activeTab` permission, then open F12 and select **HeavenzFire**.

### Panel capabilities

- **Elements:** inspect a CSS selector and read a bounded DOM summary (no page mutation).
- **Sources:** enumerate loaded page resources, read source content, open a resource in native Sources, and apply a live DevTools resource edit.
- **Network:** observe requests while the panel is open. It records method, status, MIME type, duration and a URL with query strings redacted. It does not capture headers or request/response bodies.
- **Service Workers:** inspect registrations visible to the current page, including scope and installing/waiting/active worker state. The extension's own background service worker is a separate execution context.
- **Local bridge:** check the loopback-only 144A BrowserBridge health endpoint at `127.0.0.1:18795`.
- **Workspace / Overrides:** provide the native Chrome steps. Chrome does not expose a public extension API to silently add Workspace folders or configure persistent Local Overrides, so the user confirms those actions in DevTools.

### Privacy and permission boundary

The extension requests no broad website host access. It uses `activeTab` and `scripting` only after the user invokes the extension on the inspected tab. Network observation stays in the DevTools panel's memory. The only background network request is a fixed health check to `http://127.0.0.1:18795/health`; no analytics, remote logging, or page-content upload is implemented. Query strings are redacted in the panel display. Do not treat a visible request as proof of exfiltration; inspect the destination and request purpose.

### Source editing boundary

The Sources view's **Apply live resource change** action edits the current DevTools resource. To make an edit survive reloads, first configure Chrome **Sources → Overrides** and save the resource for overrides. Workspace folder mapping is likewise performed in native DevTools after you choose and authorize the local folder.

### Tests

Run `npm test` from this directory. The DevTools extension tests validate Manifest V3 registration, least-privilege host permissions, JavaScript syntax, metadata-only network observation, and the scoped service-worker inspection path.


### Local assistant handoff

The panel can send an explicitly requested snapshot to the loopback-only `127.0.0.1:18995/api/devtools/snapshot` endpoint. Metadata sharing excludes request headers and bodies and redacts URL query strings. Source code is sent only through the separate **Share selected source** action after a confirmation prompt. The local store bounds source text, records a SHA-256 digest, and writes atomically. The local assistant reads the latest snapshot with `GET http://127.0.0.1:18995/api/devtools/snapshot`; this endpoint is not exposed to remote origins. Native Workspace/Overrides mappings remain user-configured because Chrome does not expose those settings through the public DevTools extension API.


Workspace and Overrides folders can be selected separately from the panel. The picker reads only approved text/code extensions, up to 30 files and 300 KB per selected folder (100 KB per file), and never writes to the selected directory. Folder contents are included only after the user explicitly shares the snapshot and confirms the prompt.


The BrowserBridge HTTP server now treats optional FieldCore integrations as optional at startup. If a checkout omits those modules, the core browser task API still starts, health reports capability availability, and the affected FieldCore endpoints return explicit HTTP 503 responses instead of crashing the entire bridge.


### Install in the user's Chrome profile

Chrome requires a user-visible confirmation to load an unpacked extension. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the deployed folder containing `manifest.json`:

```text
C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\BrowserBridge\\extension
```

Pin HeavenzFire, open the target page, click the extension action once to grant the tab-scoped permission, then open F12 and select **HeavenzFire**. The local BrowserBridge service uses port 18795; the local snapshot bridge is started separately with `Start-DevToolsSnapshotBridge.ps1` on port 18995. No cloud account or remote telemetry endpoint is involved.
## HeavenzFire Work: approved, tab-scoped control

The DevTools panel now exposes a bounded Work session for the currently inspected tab. This is a local execution path; it does not depend on a hosted browser agent or a metered browser-control API.

### Start and enable

1. From this directory, run `powershell -ExecutionPolicy Bypass -File .\\Start-DevToolsSnapshotBridge.ps1`. The service binds only to `127.0.0.1:18995`.
2. In Chrome, open `chrome://extensions`, enable Developer mode, and load this directory as an unpacked extension (or reload the existing HeavenzFire extension after updating its files).
3. Open the target HTTP(S) tab, open DevTools, and select the **HeavenzFire** panel.
4. Select **Work**, click **Enable Work for this tab**, and keep the panel open. The session is tab-scoped and expires after 15 seconds without a heartbeat.

### Approval and execution contract

- The local MCP may queue one action at a time for an explicitly enabled tab.
- The panel displays each queued action. Nothing executes until the user approves that exact action in the panel. Rejecting or closing the session cancels it.
- Run a fresh `snapshot` action first. It returns numbered element handles such as `hf:0` and `hf:1`; subsequent element actions must use one of those handles. A stale or disconnected element fails closed.
- Supported actions: snapshot, inspect, click an explicit non-submit button outside a form, fill an enabled non-sensitive text field, and a small keyboard allowlist. Enter, form submission, arbitrary JavaScript, resource replacement, credentials, cookies, shell, downloads, cross-origin navigation, and external publishing/payment actions are not available.
- Page results are returned to the local MCP. The local event ledger records session, approval, action, and completion metadata; it does not intentionally store page field values.
- The panel must remain open for heartbeats, approvals, and execution. Closing DevTools stops the heartbeat; the session expires and pending work is cancelled.

### MCP operations

The local MCP exposes `browser_work_list_sessions`, `browser_work_request`, `browser_work_get_request`, and `browser_work_cancel_request`. Configure `HF_DEVTOOLS_PORT=18995` for the MCP process. Queue only `snapshot` first, then use the returned `hf:N` handle for a bounded follow-up action. Check the request result after approving it in the panel.

### Local verification

Run `npm test` from this directory. The DevTools server tests include the approval lifecycle, indexed-target validation, completion, rejection, and cancellation. A successful CI run validates repository code; it does not prove that the local extension is loaded or that the local bridge is running on a particular computer.
