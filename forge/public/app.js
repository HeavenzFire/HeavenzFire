const tree = document.querySelector("#tree");
const editor = document.querySelector("#editor");
const filename = document.querySelector("#filename");
const save = document.querySelector("#save");
const status = document.querySelector("#status");
const notice = document.querySelector("#notice");
let currentPath = "";
let dirty = false;

async function api(url, options) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed: ${response.status}`);
  return data;
}

async function browse(folder = "", target = tree, depth = 0) {
  if (depth > 5) return;
  const data = await api(`/api/workspace?path=${encodeURIComponent(folder)}`);
  if (depth === 0) target.replaceChildren();
  for (const entry of data.entries) {
    const full = folder ? `${folder}/${entry.name}` : entry.name;
    const button = document.createElement("button");
    button.textContent = (entry.type === "directory" ? "▸  " : "   ") + entry.name;
    button.className = entry.type === "directory" ? "dir" : "file";
    button.style.paddingLeft = `${8 + depth * 12}px`;
    if (entry.type === "directory") {
      button.addEventListener("click", async () => {
        const existing = button.dataset.open === "1";
        button.dataset.open = existing ? "0" : "1";
        button.textContent = (existing ? "▸  " : "▾  ") + entry.name;
        let child = button.nextElementSibling;
        if (child?.classList.contains("children")) child.remove();
        if (!existing) {
          child = document.createElement("div");
          child.className = "children";
          button.after(child);
          try { await browse(full, child, depth + 1); }
          catch (error) { status.textContent = error.message; }
        }
      });
    } else {
      button.addEventListener("click", () => openFile(full, button));
    }
    target.append(button);
  }
}

async function openFile(path, button) {
  if (dirty && !confirm("Discard unsaved changes?")) return;
  try {
    const data = await api(`/api/file?path=${encodeURIComponent(path)}`);
    currentPath = data.path;
    editor.value = data.content;
    dirty = false;
    filename.textContent = currentPath;
    save.disabled = false;
    document.querySelectorAll("#tree button").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    status.textContent = "File loaded from local workspace";
  } catch (error) { status.textContent = error.message; }
}

editor.addEventListener("input", () => { dirty = true; status.textContent = "Unsaved changes"; });
save.addEventListener("click", async () => {
  if (!currentPath) return;
  save.disabled = true;
  try {
    await api("/api/file", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: currentPath, content: editor.value }) });
    dirty = false;
    status.textContent = "Saved locally";
  } catch (error) { status.textContent = error.message; }
  finally { save.disabled = false; }
});

try {
  const health = await api("/api/health");
  notice.textContent = `${health.name} · ${health.version}`;
  await browse();
} catch (error) {
  notice.textContent = "Offline";
  status.textContent = error.message;
}
