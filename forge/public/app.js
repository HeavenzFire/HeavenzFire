const $ = (id) => document.getElementById(id);
let activeRepo = null;
function show(value) { $("status").textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2); }
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  const type = response.headers.get("content-type") || "";
  const value = type.includes("application/json") ? await response.json() : await response.blob();
  if (!response.ok) throw new Error(value.error || "HTTP " + response.status);
  return value;
}
async function openFile(slug) {
  activeRepo = slug; $("active").textContent = "Editing " + slug;
  const file = await api("/api/repos/" + slug + "/files?path=" + encodeURIComponent($("file").value));
  $("content").value = file.content; $("save").disabled = false;
}
async function refresh() {
  const { repos } = await api("/api/repos"), list = $("repos"); list.replaceChildren();
  for (const repo of repos) {
    const li = document.createElement("li"), title = document.createElement("strong");
    title.textContent = repo.slug + " — " + repo.branch; li.append(title);
    const sha = document.createElement("small"); sha.textContent = "\nHEAD " + repo.head; li.append(sha);
    const actions = document.createElement("div"); actions.className = "actions";
    const edit = document.createElement("button"); edit.textContent = "Edit src/index.html";
    edit.addEventListener("click", () => openFile(repo.slug).catch(e => show(e.message))); actions.append(edit);
    for (const [label, op] of [["Commit","commit"],["Build","build"],["Preserve","preserve"],["Distribute","distribute"]]) {
      const b = document.createElement("button"); b.textContent = label;
      b.addEventListener("click", async () => {
        try { const result = await api("/api/repos/" + repo.slug + "/" + op, { method: "POST", body: "{}" }); show(result);
          if (result.artifact) { const a = document.createElement("a"); a.href = "/api/artifacts/" + result.artifact.id; a.download = repo.slug + ".bundle"; a.textContent = " Download bundle · SHA-256 " + result.artifact.sha256; $("status").append(a); }
          await refresh();
        } catch (e) { show(e.message); }
      }); actions.append(b);
    }
    li.append(actions); list.append(li);
  }
  if (!repos.length) { const li = document.createElement("li"); li.textContent = "No repositories yet."; list.append(li); }
}
$("create").addEventListener("click", async () => { try { const r = await api("/api/repos", { method: "POST", body: JSON.stringify({ name: $("name").value }) }); show(r); await refresh(); await openFile(r.repo.slug); } catch (e) { show(e.message); } });
$("refresh").addEventListener("click", () => refresh().catch(e => show(e.message)));
$("save").addEventListener("click", async () => { try { show(await api("/api/repos/" + activeRepo + "/files", { method: "PUT", body: JSON.stringify({ path: $("file").value, content: $("content").value }) })); } catch (e) { show(e.message); } });
refresh().catch(e => show(e.message));
