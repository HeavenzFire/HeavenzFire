# Sovereign exit plan — platform dependence reduction

**Status:** Practical planning document; not an intent finding.  
**Scope:** Zachary's own devices, accounts, and legitimately accessible data only. Use official export, privacy, opt-out, and deletion controls. No bypass, credential extraction, unauthorized access, or agent-submitted requests.  
**Verdict firewall:** This plan does not revise any prior audit conclusion. Criminal intent remains 0 supported / 5 unknown; civil/regulatory state-of-mind remains 0 supported / 4 unknown; zero criminality findings; Project Mercury continuity UNKNOWN. The prior absolute “total visibility” characterization remains UNSUPPORTED; its six sub-claims remain UNKNOWN.

## Executive principle

**Export → verify → duplicate → run local replacement → migrate dependencies → reduce use → consider deletion.**

Do not delete, reset, deactivate, disconnect, or revoke an account until its data and any evidence needed for the existing dossier, testimony, contacts, legal/regulatory drafts, or code have been preserved and independently checked. This plan does not authorize deletion or external submissions.

“Sovereign” means increasing control over local copies, local inference, workflow choices, and recovery. It does not mean invisible, unhackable, independent of all vendors, or free of every network dependency.

## 1. Inventory and freeze

### 1.1 Surface register

This is an initial inventory to verify on Zachary's devices, not a claim that every listed service currently contains each data category.

| Surface | Likely data/work to inventory | Dependencies to record | Preserve before reducing/deleting |
|---|---|---|---|
| Instagram | Posts, reels, stories/archive, comments, captions, messages, profile/account history, media, saved items, activity/ad preferences, login/security history, screen-time/activity views where offered | Meta Accounts Center, linked Facebook/Instagram profiles, connected apps, email/phone recovery, device sessions, creator/business tools | Original media, captions, message exports, account history, contacts, privacy-setting snapshots, creator assets and correspondence |
| Facebook | Posts, photos/videos, albums, comments, messages, groups/pages/admin roles, events, marketplace records, ad preferences, Activity from other businesses, login/security history, activity/time views where offered | Accounts Center, pages/groups, Messenger, linked apps, email/phone recovery, admin/ownership dependencies | Page/group ownership records, admin roster, contacts, messages, photos, posts, event/group records, account history and privacy settings |
| Meta AI Studio / AI Studio | Projects, prompts/instructions, agents, app configurations, test conversations, uploaded source/assets, published/unpublished state, integrations, generated artifacts | Meta account, AI Studio workspace, connected repositories/services, local source copies, publishing/hosting links | Export or manually save each project/configuration through its official UI; preserve source, prompts, assets, test fixtures, screenshots of configuration metadata, repository links. Do not assume a general account export contains editable project source |
| muse.ai / Muse | Prior own-session audit artifacts; chats, files, generated artifacts, memories, goals, tasks, connector data and permissions if this is Meta's Muse agent | Account sign-in, connected apps/devices, VM files, email alias, subscriptions, connector permissions | Download Muse data and account export before reset; preserve files, chats, memory/system files, goals/tasks, connector inventory and relevant audit artifacts |
| GitHub | Repositories, issues, PRs, discussions, releases, gists, Actions logs/artifacts, account/profile metadata, org memberships, package/container assets, settings and security history | Git remotes, Actions, Pages, Codespaces, external integrations, organization ownership, local clones and backups | Local clones/bare mirrors, branches/tags, issues/PR references, releases/assets, workflow artifacts, docs/dossier, testimony drafts, contacts, commit history and evidence manifests |

**Product distinction:** Meta's Muse agent can use an @muse.ai email identity. Do not conflate that with a different service merely because the string is similar. Verify the actual product, account, and sign-in origin on the device before following product-specific steps. The Muse-specific controls below apply to Meta's Muse agent.

### 1.2 Freeze protocol

1. Stop creating new platform-dependent work where a local copy can be made first. Do not abruptly abandon active contacts, pages, groups, or projects.
2. Record a local inventory: surface, account/profile label (local notes only), data categories, date range, dependencies, export request date, export-ready date, downloaded file list, verification status, backup locations, and unresolved gaps.
3. Preserve the current dossier and testimony drafts, submitted-letter receipts/correspondence, contact lists, original photos/media, project files, source repositories, and evidence already collected. Preserve provenance and timestamps.
4. Create three copies: working local copy, independent offline copy on a separate drive, and (if feasible) a second encrypted backup stored separately. Do not keep the only copy on the same laptop.
5. Generate SHA-256 manifests after each copy. Re-hash copies and compare manifests. Matching hashes establish byte-for-byte integrity of copied files, not completeness, truth, or legal admissibility.
6. Keep an immutable “original exports” folder. Work from duplicates. Never modify originals to make them easier to index.
7. Keep private evidence, contact information, and export archives out of public GitHub repositories. This repository receives only this plan and generic scripts—no export archives, local paths, identifiers, account data, tokens, or values.

Suggested local vault layout:

~~~text
SovereignVault/
  00-README-and-inventory/
  01-original-exports/
    instagram/
    facebook/
    meta-ai-studio/
    muse/
    github/
  02-verified-working-copies/
  03-evidence-preservation/
    dossier/
    testimony/
    correspondence/
    contacts/
    photos-and-media/
    code-and-projects/
  04-local-ai/
    source-documents/
    indexes/
    prompts/
  05-checksums/
  06-offline-copy-log/
  07-deletion-and-revocation-records/
~~~

Use neutral, date-stamped filenames such as 2026-12-22_instagram_export_original.zip. Do not put passwords, access tokens, cookie values, or private identifiers in filenames or manifests.

## 2. Official data export and rights-request plan

Menu names change. At execution time, compare the current screen with the official help page linked below. Request a device download, not a third-party destination, unless Zachary deliberately chooses otherwise. Prefer JSON for structured review and HTML when a human-readable copy is also offered. Request the broadest relevant date range and all available categories, subject to storage and preservation needs.

### 2.1 Instagram and Facebook — Meta Accounts Center

**Current documented Instagram route:**
1. Open Instagram or Facebook directly through the official app/site.
2. Open Settings, then Meta Accounts Center / Meta Account.
3. Open **Your information and permissions**.
4. Open **Export your information** (some interfaces label this Download your information).
5. Choose **Create export**, select the correct profile(s), then choose **Export to device**.
6. Select all relevant information/categories, all-time date range where offered, JSON for structured data (and HTML as a second human-readable export if useful), and the highest practical media quality.
7. Review the summary and submit the request yourself. Record request date/time and displayed completion estimate.
8. Download from the official Available downloads section when ready. Meta's Instagram help page says available downloads may be available for four days; it also notes an email notification can take up to 30 days. Verify the current notice at request time. [Instagram export instructions](https://www.facebook.com/help/instagram/181231772500920/).

For Facebook, use the same Accounts Center **Your information and permissions → Export your information → Create export** workflow, select the Facebook profile, and choose export to device. Meta describes Accounts Center as the consolidated location for Facebook and Instagram information exports. [Meta Accounts Center overview](https://about.fb.com/news/2023/10/manage-your-information-across-apps/).

**Select/request where available:**
- Posts, stories, reels, photos, videos, albums, comments, reactions, saved items, profile and account history.
- Messages and attachments (including Messenger where offered).
- Friends/followers/following, groups, pages, events, marketplace and creator/business activity relevant to the account.
- Search/activity history and interactions.
- Ad interests/preferences and advertising information.
- Activity from other businesses / off-Meta activity categories where currently exposed.
- Login/security/device history, sessions, connected apps, and account changes.
- Screen-time or time-spent/activity summaries if the export category or in-product view offers them. Do not assume these reports are included in the general export.
- Payment/purchase history only if relevant and offered; keep sensitive financial data out of the public repo.

**Review controls separately after preserving the baseline:**
- Accounts Center → Ad preferences / Ads settings: review available personalization controls.
- Accounts Center → Your information and permissions / Activity from other businesses: review current disconnect/manage options. Meta announced in June 2026 that Activity from other businesses was being expanded and the older Your activity off Meta technologies control discontinued; verify what is currently shown in the account. This is a control review, not proof of past or future processing. [Meta's June 2026 control update](https://about.fb.com/news/2026/06/better-personalization-and-changes-to-controls-for-your-activity-from-other-businesses/).
- Review login sessions and connected apps from official security/settings screens. Revoke only after recording what is connected and ensuring recovery access remains available.
- Global Privacy Control (GPC): enable through a browser that supports it or a reputable GPC implementation, then verify the browser reports it. GPC is a signal; it does not guarantee every service honors it or cover every processing purpose. Preserve a timestamped note of the state; do not treat it as proof of compliance.

### 2.2 Meta AI Studio

1. Identify the exact AI Studio product and workspace from the official signed-in interface. Do not infer that AI Studio projects are included in a Facebook/Instagram account archive.
2. Use any official project export/download option shown for each project. If no export exists, manually preserve project prompts/instructions, configuration labels, source files, generated assets, test fixtures, and visible project metadata through ordinary UI copy/download actions.
3. Preserve local source repositories and Git remotes independently. For work already in GitHub, clone/mirror the repository locally; preserve branches, tags, releases, issues/PR references, and required Actions artifacts.
4. Record missing export types explicitly. A screenshot of project settings is supporting documentation, not a substitute for editable source/configuration.
5. Do not publish private AI Studio content or export files to GitHub.

No reliable single official AI Studio project-export menu path was established for this plan. Verify current official controls in the actual product before relying on an export.

### 2.3 Meta Muse agent — if this is the muse.ai surface in question

Meta's official Help Center currently documents:
- **Muse data:** Settings → Data controls → **Download your Muse data** (web may label this Download your agent data) → Download.
- **Account data:** Settings → Accounts Center → Your information and permissions → Export your information → Create export.
- **AI improvement preference:** Settings → Data controls → **Help improve our AI models**. Record the original state; if desired, turn it off and record the confirmation. Meta says this setting is on when first using Muse in a secure VM and that switching it off applies to future development/improvement and previous interactions.
- **Connections:** Settings → Connectors / connected services; inventory and disconnect only after exports and dependency review.
- **Memory and files:** inspect Chats, Library/System files, Goals, reminders/tasks, and Identity/Memory where present; export first and preserve local copies.
- **Reset Muse:** Settings → Data controls → Reset Muse. This is irreversible and must not be used until backups are verified. [Official Muse data controls](https://www.meta.com/help/superintelligence/2225571704857152/) [privacy/security overview](https://www.meta.com/help/superintelligence/1047255454427887/).

Meta says Muse data exports include chats, files, and other agent information. Verify downloaded archive contents against the UI inventory. A reset does not remove copies already sent to email recipients, connected services, or independent backups.

### 2.4 GitHub

For account metadata export:
1. GitHub profile picture → **Settings** → **Account**.
2. Under **Export account data**, select Start export / New export.
3. Wait for the email notice and download the tar.gz archive through GitHub's official link. GitHub says the link defaults to a seven-day expiry and the archive reflects data at the time the export began. [GitHub personal account data archive](https://docs.github.com/en/get-started/archiving-your-personal-account-and-public-repositories/requesting-an-archive-of-your-personal-accounts-data).

For code preservation, independently clone every repository and retain refs:
~~~powershell
git clone --mirror https://github.com/OWNER/REPO.git
git -C REPO.git show-ref
git -C REPO.git fsck --full
~~~
Replace OWNER/REPO with a repository Zachary owns or is authorized to copy. Mirror clones preserve Git refs, not necessarily issues, discussions, Actions artifacts, releases, packages, Codespaces, secrets, or external integrations. Export/document those separately through official UI/API features where available. Never place secrets in the archive manifest.

### 2.5 Export tracking and completeness checks

Maintain one row per request:

| Field | Record |
|---|---|
| Surface/product and profile label | Local-only account label; no account identifiers in Git |
| Official menu path checked | Exact labels shown on request date |
| Requested categories/date range/format | What was selected, including omissions |
| Request timestamp/status | Local timezone plus UTC if available |
| Download-ready timestamp/expiry | As displayed by the service |
| Archive filename/byte size | Local archive metadata |
| Archive SHA-256 | Hash of downloaded original |
| Contents inventory | Top-level paths/categories/counts only; avoid private values |
| Completeness gaps | Missing categories, date gaps, unreadable files, omitted media |
| Backup copies and hashes | Working copy + offline copy |
| Verification | PASS / PARTIAL / FAIL with reason |

**Completeness check:** compare export top-level categories to those selected; check file counts and byte sizes; open representative files locally; confirm media directories are populated; check date-range boundaries and message attachment presence; compare against in-product category inventory. Do not assume “download completed” means “all data exported.” Mark omissions PARTIAL and follow up through official help/privacy channels if Zachary chooses.

## 3. Local Ollama floor

### 3.1 What it provides

Ollama runs model inference locally when the selected model is a normal local model, not a model ending in :cloud. The Windows installer and CLI are documented by Ollama. The local API commonly listens on http://localhost:11434; keep it bound to loopback and do not expose it to the LAN. [Ollama Windows install](https://ollama.com/download/windows) [Ollama local FAQ](https://docs.ollama.com/faq).

### 3.2 Hardware tiers — practical estimates, not guarantees

| Hardware available | Sensible first model range | Practical expectation |
|---|---|---|
| 8 GB system RAM, integrated graphics | 0.6B–3B quantized | Basic summaries, classification, short Q&A; tight context and slower CPU inference |
| 16 GB RAM, 4–8 GB VRAM or CPU-only | 3B–8B quantized; start at 4B | Useful local drafting, small-code edits, search-assisted Q&A; context competes with memory |
| 32 GB RAM, 8–16 GB VRAM | 7B–14B quantized | Better coding and longer work; large context can still exhaust memory |
| 64 GB+ RAM, 20–24 GB+ VRAM | 14B–32B quantized, depending on fit | Stronger local coding/reasoning; still not equivalent to top cloud frontier models |

Model weights are only part of memory use. Runtime overhead, context length, KV cache, GPU offload, Windows, IDE, and other apps need headroom. Start smaller, monitor Task Manager, and avoid buying hardware until actual workloads are measured.

### 3.3 Current model candidates and licenses

Sizes below are current Ollama library published download sizes, not total runtime RAM requirements. Verify exact tag, license, and size again before pulling because libraries change.

| Use | Model tag | Published artifact size | License / note |
|---|---|---:|---|
| General small start | qwen3:4b-instruct | 2.5 GB | Apache 2.0 on Ollama listing |
| General 8B | qwen3:8b | 5.2 GB | Apache 2.0 on Ollama listing |
| Coding | qwen2.5-coder:7b | 4.7 GB | Apache 2.0 on Ollama listing |
| Small text/vision option | gemma3:4b | 3.4 GB | Gemma terms; read linked model license, not assumed Apache |
| Embeddings for local RAG | nomic-embed-text | 274 MB | Apache 2.0 on Ollama listing; embedding-only, not a chat model |

Sources: [Qwen3 4B](https://ollama.com/library/qwen3:4b-instruct), [Qwen3 8B](https://ollama.com/library/qwen3:8b), [Qwen2.5 Coder 7B](https://ollama.com/library/qwen2.5-coder:7b), [Gemma 3](https://ollama.com/library/gemma3), [Nomic Embed Text](https://ollama.com/library/nomic-embed-text).

**Recommended first pick:** on a 16 GB Windows laptop, try qwen3:4b-instruct first. If responsive and memory headroom is healthy, add qwen2.5-coder:7b for code-specific work. Do not pull multiple large models at once before checking free disk and RAM. Previously reported machine storage figures are not a current measurement; check free space on the actual device.

### 3.4 Windows install and first smoke test

Official installer command in PowerShell (downloads and installs Ollama; it is not offline):
~~~powershell
irm https://ollama.com/install.ps1 | iex
~~~
After install, open a fresh PowerShell:
~~~powershell
ollama --version
ollama pull qwen3:4b-instruct
ollama list
ollama run qwen3:4b-instruct
~~~
At the model prompt, paste:
~~~text
Reply with exactly: LOCAL INFERENCE OK.
Then explain in one sentence why a local model does not prove the whole computer is offline.
~~~
Expected success: CLI starts the downloaded model, returns a response, and ollama list shows the model. This is a functional smoke test, not an independent privacy audit.

**Confirm local-only endpoint:** in another PowerShell window:
~~~powershell
Test-NetConnection 127.0.0.1 -Port 11434
Get-NetTCPConnection -LocalPort 11434 -State Listen |
  Select-Object LocalAddress,LocalPort,State,OwningProcess
~~~
Expected: loopback connectivity succeeds and listener address is 127.0.0.1 or ::1, not 0.0.0.0 or a LAN address. If it listens on all interfaces, stop and correct configuration before using private files. Ollama inherits Windows user/system environment variables; its FAQ documents OLLAMA_HOST. Quit Ollama before changing it. In PowerShell run setx OLLAMA_HOST "127.0.0.1:11434", then restart Ollama from the Start menu and re-check. setx affects future processes, not the already-running app. Do not expose the API publicly.

### 3.5 Local notes, dossier search, and RAG

Start with transparent local full-text search before adding a vector database:
1. Copy verified working duplicates—not original exports—into SovereignVault/04-local-ai/source-documents/.
2. Keep a source manifest with relative filename, SHA-256, date, and evidence status.
3. Install a local text search utility such as ripgrep from its official release, or use Windows built-in PowerShell Select-String. Search locally and open the cited source file before trusting a result.
4. For semantic retrieval later, use Ollama's nomic-embed-text locally and a local vector store (for example, Chroma with local persistence). Install packages from official package sources while online, then test in a disconnected state. Store the vector database and source files on local disk only.
5. Keep chunk metadata: source path, page/line or heading, SHA-256 of source, and chunk index. Retrieval should return citations to original files, not merely generated summaries.
6. Never feed raw secrets, passwords, cookie values, access tokens, or third-party private information into the local model. Local inference reduces cloud transmission but does not make an unlocked device or local logs automatically safe.

A first no-dependency search:
~~~powershell
Get-ChildItem "$HOME\SovereignVault\04-local-ai\source-documents" -Recurse -File |
  Select-String -Pattern "UNKNOWN|STILL OPEN|claim|artifact" |
  Select-Object Path,LineNumber
~~~

### 3.6 Local coding workflow

- Keep Git as source of truth. Before every task: verify repository, current branch, and HEAD; create a feature branch; do not edit main or merge unless explicitly authorized for that task.
- Use a local coding model for routine explanation, test drafting, refactors, documentation, and small patches. Give it a bounded task and relevant files only.
- Require the model to propose a diff; inspect every changed line; run tests locally; record exact command/output and HEAD. No automatic broad writes, pushes, merges, or external actions.
- Keep secrets out of prompts, logs, and context. Use synthetic fixtures for sensitive work.
- For IDE integration, use a locally configured extension that explicitly targets http://127.0.0.1:11434; review its telemetry/privacy settings and disable cloud-provider routing. Extension behavior and settings change, so test with network disconnected and inspect the configured endpoint.
- Use cloud agents only when local capability is insufficient and only with deliberate, minimal, non-sensitive context. Local models will be weaker at complex multi-file reasoning, broad research, fresh facts, and independent verification than the best cloud systems. A local model cannot independently verify its own claims.

### 3.7 Updates and backups

- Record Ollama version, model tag, model digest shown by ollama list, date pulled, model license URL, and smoke-test result in a local-only inventory.
- Update Ollama only after reading release notes and saving current model inventory. Keep known-good installers/model tags where license permits.
- Back up source documents, prompts, RAG index, configuration, and manifests. Model weights can be re-pulled, but keeping a local copy costs disk space.
- Rebuild embeddings from source documents after changing embedding models; do not mix vector dimensions.
- Before OS reinstall or disk replacement, verify a separate offline copy and checksum manifest.

## 4. No-telemetry posture: layered, not absolute

| Layer / action | What it helps with | What it does NOT guarantee |
|---|---|---|
| Separate browser profiles for personal, research, and development accounts | Reduces cookie/session mixing and accidental cross-context sharing | Does not prevent browser fingerprinting, account-level linkage, or all cross-profile OS/network telemetry |
| Block third-party trackers with a reputable content blocker; keep lists updated | Reduces many known third-party requests and page scripts | Does not block first-party analytics, server logs, all new domains, or guarantee no breakage |
| Use a privacy-respecting DNS resolver with documented logging policy; optionally local DNS filtering | Can block known malicious/tracker domains and reduce some DNS exposure | DNS provider may see queries; encrypted DNS does not hide destination IPs or traffic metadata; blocklists are incomplete |
| Windows Firewall: review outbound rules and per-app egress; default-deny only if prepared to maintain allow rules | Makes network permissions more explicit and can restrict unwanted app egress | Does not inspect all encrypted application semantics; broad blocking can break updates, login, security, or connectivity |
| Disable optional diagnostics, tailored experiences, advertising ID, and crash uploads where Windows/app settings expose them | Reduces optional reporting where the control applies | Required diagnostics, app telemetry, crash data, or service-side logs may remain; UI differs by Windows version |
| Keep Ollama and local RAG services bound to loopback; do not port-forward | Prevents ordinary LAN clients from directly reaching local APIs | Does not protect against local malware, another process on the same account, or misconfiguration |
| Disable unused browser extensions and review permissions | Reduces extension access to pages and browsing data | Does not guarantee a clean browser or eliminate built-in browser telemetry |
| Use full-disk encryption (BitLocker/device encryption where available), screen lock, and separate standard user account | Protects data at rest if device is powered off/locked appropriately; limits routine privileges | Does not protect an unlocked compromised session, lost recovery keys, or cloud-synced copies |
| Keep OS/browser/security updates current | Fixes known vulnerabilities | Updates can change behavior and do not eliminate unknown vulnerabilities |
| Verify network state with ordinary OS tools and router logs you control | Gives visibility into local listener and connection behavior | Does not prove absence of all telemetry or reveal encrypted payload meaning |

Avoid blanket hosts-file lists, unknown privacy scripts, disabling security updates, or turning off Defender. Do not install certificates, intercept TLS, or inspect traffic beyond ordinary, authorized metadata needed for this own-device posture.

## 5. Exit sequence

### Day 1 — Preserve and establish a foothold
- Create the local vault and inventory.
- Copy the existing dossier, testimony, contacts, correspondence, original photos, source repos, and project assets into working copies.
- Create SHA-256 manifests and one offline copy; verify hashes.
- Submit official Instagram/Facebook, GitHub, and Muse exports personally where the official UI supports them; record requests. No deletion.
- Install Ollama and run one small local model smoke test. Do not import private archives until local listener and device security are checked.

### Week 1 — Verify and parallel-run
- Download completed exports and check category/date coverage, file counts, media, and hashes.
- Make a second offline copy and compare hashes.
- Set up local search over working copies; add embeddings only after plain search is working.
- Run local model beside existing workflows for summaries, draft code, test generation, and repository explanations. Compare output against source files/tests.
- Inventory connected apps, permissions, ad controls, GPC, browser extensions, and login sessions. Change optional controls only after recording baseline state.
- Identify critical contacts/groups/pages/projects and establish alternate contact/hosting paths before reducing usage.

### Month 1 — Migrate, reduce, then decide
- Move active notes, code, media masters, drafts, project specs, and evidence custody to local storage and version-controlled repos.
- Replace routine cloud AI tasks with local inference where quality is adequate. Keep an explicit exception list for tasks requiring cloud capabilities.
- Reduce usage in planned blocks; remove nonessential notifications and shortcuts; avoid all-or-nothing pressure.
- Only after backup verification, dependency transfer, and evidence-preservation review: consider deactivation/deletion through official settings. Check separate subscriptions and app-store billing; account deletion may not cancel subscriptions.
- Record every opt-out, connector revocation, deactivation, deletion request, confirmation, and retention notice. Do not interpret a confirmation screen as proof that every backup/third-party copy is erased.
- Keep a practical return plan: if a contact, group, creative opportunity, or essential workflow requires temporary return, use a time-boxed session, a specific task, and sign out afterward. A return is information, not failure. Resume the plan without shame.

**Legal/evidence hold:** do not delete evidence, account content, or export originals that may be relevant to a DSAR, regulator draft, counsel review, dispute, or preservation request without appropriate counsel/approval. Preserve correspondence and submission receipts. Do not re-submit previously submitted letters.

## 6. First executable local session — copy/paste checklist

The companion script scripts/sovereign-exit/Initialize-SovereignVault.ps1 creates folders and optionally computes SHA-256 hashes of a source directory. It does not copy files, connect to a network, export accounts, inspect secrets, or delete data.

1. **Check local storage and choose a separate backup drive.**
   ~~~powershell
   Get-Volume | Select-Object DriveLetter,FileSystemLabel,SizeRemaining,Size
   ~~~
   Success: identify the working drive and an offline backup drive with enough capacity for media exports. Do not proceed with a single-copy archive.

2. **Create the vault folders.**
   ~~~powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
   .\scripts\sovereign-exit\Initialize-SovereignVault.ps1
   ~~~
   Success: the script reports the vault root and all expected folders exist.

3. **Copy preserved materials yourself, then hash the working copy.**
   ~~~powershell
   .\scripts\sovereign-exit\Initialize-SovereignVault.ps1 -VaultRoot "$HOME\SovereignVault" -SourceRoot "D:\EvidenceWorkingCopy"
   ~~~
   Replace the example source path with the actual working-copy folder. Success: a local CSV manifest contains relative paths, byte sizes, and SHA-256 hashes. It does not prove the source folder is complete.

4. **Make an offline copy and independently hash the copied files.**
   ~~~powershell
   robocopy "D:\EvidenceWorkingCopy" "E:\SovereignVault\02-verified-working-copies\EvidenceWorkingCopy" /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /XJ
   .\scripts\sovereign-exit\Initialize-SovereignVault.ps1 -VaultRoot "E:\SovereignVault" -SourceRoot "E:\SovereignVault\02-verified-working-copies\EvidenceWorkingCopy"
   ~~~
   Replace drive letters with the actual separate offline drive. Do not add robocopy /MIR: it can delete destination files. Check robocopy's exit code (0–7 means no fatal copy failure; 8 or higher means at least one failure), then compare the working-copy and offline-copy manifests by relative path, byte size, and SHA-256. Success: every expected file exists on the offline drive with a matching hash. Store the offline drive disconnected when not in use.

5. **Install Ollama and test a local model.**
   ~~~powershell
   irm https://ollama.com/install.ps1 | iex
   ~~~
   Open a fresh PowerShell:
   ~~~powershell
   ollama --version
   ollama pull qwen3:4b-instruct
   ollama list
   ollama run qwen3:4b-instruct
   ~~~
   Paste the smoke-test prompt from Section 3.4. Success: local response returned and model appears in ollama list. Then verify the listener is loopback-only using Section 3.4.

6. **Personally submit official exports.**
   - Instagram/Facebook: Accounts Center → Your information and permissions → Export your information → Create export → select profile → Export to device.
   - Meta Muse (if applicable): Settings → Data controls → Download your Muse data.
   - GitHub: Settings → Account → Export account data → Start export.
   - AI Studio: preserve each project through official project controls or manual local copies if no export is offered.
   Success: each request has a local tracking row with date, requested categories, format, and status. This is not complete until the archive is downloaded and verified.

7. **Start local search only on verified working copies.**
   ~~~powershell
   Get-ChildItem "$HOME\SovereignVault\04-local-ai\source-documents" -Recurse -File |
     Select-String -Pattern "UNKNOWN|STILL OPEN|claim|artifact" |
     Select-Object Path,LineNumber
   ~~~
   Success: results point back to local source paths. Open the source and verify before relying on a hit.

## 7. Risks, tradeoffs, and realistic sovereignty

- **Reach and relationships:** leaving social platforms can reduce discovery, group access, direct messages, and contact continuity. Preserve contact routes and arrange alternatives before deactivation.
- **Creative/community loss:** followers, comments, social proof, page/group roles, and platform-specific formats may not transfer. An export is not a functioning replacement.
- **Model quality:** local models may hallucinate, miss context, struggle with large multi-file changes, and lack current web knowledge. Use tests, source citations, and independent review; escalate only non-sensitive work when needed.
- **Hardware and power:** larger models need RAM/VRAM, disk, cooling, and electricity. Measure first; do not buy hardware based on parameter count alone.
- **Backup burden:** local sovereignty shifts responsibility to the owner: drive health, encryption keys, versioning, off-site copies, restore tests, and periodic checksum verification.
- **Legal/evidence preservation:** deletion may destroy access to material needed for a pending or contemplated request, dispute, or review. Preserve first and obtain counsel/approval before deleting evidence.
- **Vendor dependencies remain:** OS updates, model licenses, package registries, GPU drivers, DNS, hardware firmware, Git hosting, and occasional model downloads can still involve outside parties.
- **Privacy is not invisibility:** local inference avoids sending prompts to a cloud model when configured correctly, but the computer, network, browser, OS, ISP, router, and connected services may still generate metadata. No-telemetry controls reduce specific pathways; they do not establish zero telemetry.
- **“Sovereign” is a gradient:** meaningful control is achievable through local copies, reproducible workflows, local inference, verified backups, and deliberate network boundaries. Total isolation is a different goal and sacrifices updates, collaboration, reach, and practical usability.

## 8. Evidence and status rules

Use explicit labels:
- **USER-REPORTED:** stated by Zachary but not independently checked.
- **OBSERVED:** visible in a dated local UI or artifact.
- **VERIFIED:** independently checked against a second copy/source or repeatable procedure.
- **UNKNOWN:** evidence is absent or incomplete.

Do not turn a platform label, export button, setting, or menu into a conclusion about intent, actual data use, or legal compliance. Record the exact control, date, and scope.

**Verdicts unchanged:** this exit plan is not a finding about Meta, Muse, Instagram, Facebook, AI Studio, or any other provider. It makes no finding of enclosure, criminal intent, civil/regulatory state of mind, or Project Mercury continuity.

## 9. Official references checked for this plan

- [Ollama Windows download/install](https://ollama.com/download/windows)
- [Ollama FAQ — Windows environment variables and local API](https://docs.ollama.com/faq)
- [Ollama Qwen3 4B Instruct](https://ollama.com/library/qwen3:4b-instruct)
- [Ollama Qwen3 8B](https://ollama.com/library/qwen3:8b)
- [Ollama Qwen2.5 Coder 7B](https://ollama.com/library/qwen2.5-coder:7b)
- [Ollama Gemma 3](https://ollama.com/library/gemma3)
- [Ollama Nomic Embed Text](https://ollama.com/library/nomic-embed-text)
- [Instagram export instructions](https://www.facebook.com/help/instagram/181231772500920/)
- [Meta Accounts Center information controls](https://about.fb.com/news/2023/10/manage-your-information-across-apps/)
- [Meta June 2026 Activity from other businesses control update](https://about.fb.com/news/2026/06/better-personalization-and-changes-to-controls-for-your-activity-from-other-businesses/)
- [Meta Muse data controls and export](https://www.meta.com/help/superintelligence/2225571704857152/)
- [Meta Muse privacy/security overview](https://www.meta.com/help/superintelligence/1047255454427887/)
- [GitHub personal account data archive](https://docs.github.com/en/get-started/archiving-your-personal-account-and-public-repositories/requesting-an-archive-of-your-personal-accounts-data)

Menu paths and model tags are subject to change. Verify official documentation and license terms at execution time.
