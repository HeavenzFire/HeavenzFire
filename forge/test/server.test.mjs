import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createForgeServer } from "../server.mjs";

function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true }); let stdout = "", stderr = "";
    p.stdout.on("data", x => stdout += x); p.stderr.on("data", x => stderr += x);
    p.on("error", reject); p.on("close", code => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr)));
  });
}
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "forge-m1-")), home = path.join(root, "data");
  const server = createForgeServer({ home });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await fs.rm(root, { recursive: true, force: true }); });
  async function request(route, options = {}) {
    const r = await fetch(base + route, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
    const type = r.headers.get("content-type") || "";
    return { status: r.status, body: type.includes("application/json") ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
  }
  return { root, home, request };
}

test("health and UI load without telemetry or external runtime references", async t => {
  const f = await fixture(t), h = await f.request("/api/health"), page = await f.request("/");
  assert.equal(h.status, 200); assert.equal(h.body.mode, "offline-local"); assert.equal(page.status, 200);
  const js = await fs.readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /https?:\/\//i); assert.doesNotMatch(js, /sendBeacon|google-analytics|segment\.io/i);
});

test("create initializes a real local Git repository on a non-main branch", async t => {
  const f = await fixture(t), r = await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Offline Demo" }) });
  assert.equal(r.status, 201);
  const repo = path.join(f.home, "repos", "offline-demo");
  assert.equal((await run("git", ["branch", "--show-current"], repo)).stdout.trim(), "forge/initial");
  assert.match((await run("git", ["rev-parse", "HEAD"], repo)).stdout.trim(), /^[a-f0-9]{40}$/);
  assert.equal((await run("git", ["remote"], repo)).stdout.trim(), "");
});

test("edit and commit create a real Git checkpoint", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Commit Demo" }) });
  const edit = await f.request("/api/repos/commit-demo/files", { method: "PUT", body: JSON.stringify({ path: "src/index.html", content: "<h1>Edited offline</h1>\n" }) });
  assert.equal(edit.status, 200);
  const commit = await f.request("/api/repos/commit-demo/commit", { method: "POST", body: "{}" });
  assert.equal(commit.status, 200); assert.match(commit.body.head, /^[a-f0-9]{40}$/);
  assert.equal((await run("git", ["show", "HEAD:src/index.html"], path.join(f.home, "repos", "commit-demo"))).stdout, "<h1>Edited offline</h1>\n");
});

test("static build is deterministic and never runs project scripts", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Build Demo" }) });
  await f.request("/api/repos/build-demo/files", { method: "PUT", body: JSON.stringify({ path: "src/page.html", content: "<main>offline build</main>" }) });
  const a = await f.request("/api/repos/build-demo/build", { method: "POST", body: "{}" });
  const out = path.join(f.home, "repos", "build-demo", "dist");
  assert.equal(await fs.readFile(path.join(out, "page.html"), "utf8"), "<main>offline build</main>");
  const b = await f.request("/api/repos/build-demo/build", { method: "POST", body: "{}" });
  assert.equal(a.body.sha256, b.body.sha256); assert.equal(a.body.files, 2);
});

test("preserve verifies a Git bundle and restores it into an independent clone", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Preserve Demo" }) });
  const r = await f.request("/api/repos/preserve-demo/preserve", { method: "POST", body: "{}" });
  assert.equal(r.status, 201); const a = r.body.artifact; assert.match(a.sha256, /^[a-f0-9]{64}$/);
  const bundle = path.join(f.home, "preservation", a.file), repo = path.join(f.home, "repos", "preserve-demo");
  await run("git", ["bundle", "verify", bundle], repo);
  const clone = path.join(f.root, "recovered"); await run("git", ["clone", bundle, clone], f.root);
  assert.equal((await run("git", ["rev-parse", "HEAD"], clone)).stdout.trim(), a.head);
  assert.match(await fs.readFile(path.join(clone, "src", "index.html"), "utf8"), /Built offline/);
});

test("distribution downloads the exact verified bundle bytes", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Export Demo" }) });
  const r = await f.request("/api/repos/export-demo/distribute", { method: "POST", body: "{}" });
  assert.equal(r.status, 201); const a = r.body.artifact;
  const d = await f.request("/api/artifacts/" + a.id);
  assert.equal(d.status, 200); assert.equal(d.body.length, a.bytes);
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(d.body).digest("hex"), a.sha256);
});

test("dirty repositories cannot be falsely preserved or distributed", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Dirty Demo" }) });
  await f.request("/api/repos/dirty-demo/files", { method: "PUT", body: JSON.stringify({ path: "README.md", content: "uncommitted" }) });
  assert.equal((await f.request("/api/repos/dirty-demo/preserve", { method: "POST", body: "{}" })).status, 409);
  assert.equal((await f.request("/api/repos/dirty-demo/distribute", { method: "POST", body: "{}" })).status, 409);
});

test("traversal and credential-like paths are rejected", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Safety Demo" }) });
  for (const p of ["../escape.txt", ".env", "secrets/id_rsa", "private.pem", ".git/config"]) {
    const r = await f.request("/api/repos/safety-demo/files", { method: "PUT", body: JSON.stringify({ path: p, content: "blocked" }) });
    assert.ok([400,403].includes(r.status), p + " status " + r.status);
  }
});

test("no arbitrary command endpoint is exposed", async t => {
  const f = await fixture(t);
  assert.equal((await f.request("/api/exec", { method: "POST", body: JSON.stringify({ command: "whoami" }) })).status, 404);
});

test("cross-origin localhost requests from another port are rejected", async t => {
  const f = await fixture(t);
  const r = await f.request("/api/repos", { headers: { origin: "http://127.0.0.1:9999" } });
  assert.equal(r.status, 403);
});

test("symlinked project files are rejected where the host permits symlink creation", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "Symlink Demo" }) });
  const repo = path.join(f.home, "repos", "symlink-demo");
  try { await fs.symlink(path.join(repo, "README.md"), path.join(repo, "src", "linked.txt")); }
  catch (e) { if (["EPERM","EACCES","UNKNOWN"].includes(e.code)) return t.skip("Host policy does not permit test symlink creation"); throw e; }
  const r = await f.request("/api/repos/symlink-demo/files?path=src/linked.txt");
  assert.equal(r.status, 403);
});

test("build ignores project lifecycle scripts and does not execute them", async t => {
  const f = await fixture(t);
  await f.request("/api/repos", { method: "POST", body: JSON.stringify({ name: "No Script Demo" }) });
  const packageJson = JSON.stringify({ scripts: { build: "node -e \"require('fs').writeFileSync('SHOULD_NOT_EXIST','yes')\"" } });
  await f.request("/api/repos/no-script-demo/files", { method: "PUT", body: JSON.stringify({ path: "package.json", content: packageJson }) });
  const r = await f.request("/api/repos/no-script-demo/build", { method: "POST", body: "{}" });
  assert.equal(r.status, 200);
  await assert.rejects(fs.access(path.join(f.home, "repos", "no-script-demo", "SHOULD_NOT_EXIST")));
});
