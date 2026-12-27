import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile as execCb } from "node:child_process";
const execFile = promisify(execCb);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_HOME = path.join(process.env.LOCALAPPDATA || os.homedir(), "HeavenzFire", "Forge");
const MAX_FILE = 1024 * 1024;
const BLOCKED = new Set([".git", ".ssh", "node_modules", ".npmrc", ".pypirc", "credentials", "id_rsa", "id_ed25519"]);
const SUFFIXES = [".pem", ".key", ".p12", ".pfx", ".secret", ".token"];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const json = (res, status, value) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
  res.end(JSON.stringify(value));
};
function inside(root, file) { const r = path.relative(root, file); return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r)); }
function localOnly(req) {
  const host = String(req.headers.host || "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw fail("Localhost Host header required", 403);
  if (req.headers.origin) { const o = new URL(req.headers.origin); if (!["127.0.0.1", "localhost", "::1"].includes(o.hostname.toLowerCase()) || o.host.toLowerCase() !== String(req.headers.host || "").toLowerCase()) throw fail("Cross-origin request rejected", 403); }
}
function segments(value) {
  if (typeof value !== "string" || !value || value.includes("\\") || value.includes("\0")) throw fail("Invalid relative path");
  const p = value.split("/");
  if (p.some(x => !x || x === "." || x === ".." || BLOCKED.has(x) || x.startsWith(".env") || SUFFIXES.some(s => x.toLowerCase().endsWith(s)))) throw fail("Protected path", 403);
  return p;
}
async function safeFile(root, rel, missing = false) {
  const parts = segments(rel), file = path.resolve(root, ...parts);
  if (!inside(root, file)) throw fail("Path escapes repository", 403);
  let cursor = root;
  for (const part of parts) { cursor = path.join(cursor, part); try { if ((await fs.lstat(cursor)).isSymbolicLink()) throw fail("Symlink rejected", 403); } catch (e) { if (e.code === "ENOENT" && missing) break; throw e; } }
  return file;
}
async function body(req) {
  let raw = ""; for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > MAX_FILE + 8192) throw fail("Request too large", 413); }
  try { return JSON.parse(raw || "{}"); } catch { throw fail("Expected JSON"); }
}
const slugOK = s => typeof s === "string" && /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(s);
async function git(repo, args) { return execFile("git", args, { cwd: repo, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }); }
async function getRepo(home, slug) {
  if (!slugOK(slug)) throw fail("Invalid repository id");
  const root = path.join(home, "repos"), repo = path.resolve(root, slug);
  if (!inside(root, repo)) throw fail("Invalid repository path", 403);
  const st = await fs.lstat(repo).catch(() => null);
  if (!st?.isDirectory() || st.isSymbolicLink()) throw fail("Repository not found", 404);
  return repo;
}
async function filesUnder(root, dir = root, out = []) {
  for (const e of (await fs.readdir(dir, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
    if (e.name === ".git" || e.name === "dist") continue;
    const f = path.join(dir, e.name), st = await fs.lstat(f);
    if (st.isSymbolicLink()) throw fail("Symlink rejected", 403);
    if (st.isDirectory()) await filesUnder(root, f, out);
    else if (st.isFile()) { const rel = path.relative(root, f).split(path.sep).join("/"); segments(rel); if (st.size > MAX_FILE) throw fail("File exceeds 1 MiB", 413); out.push({ full: f, rel, size: st.size }); }
  }
  return out;
}

async function bundle(repo, home, folder) {
  if ((await git(repo, ["status", "--porcelain", "--untracked-files=all"])).stdout.trim()) throw fail("Commit changes before preserving or distributing", 409);
  const head = (await git(repo, ["rev-parse", "HEAD"])).stdout.trim();
  const branch = (await git(repo, ["branch", "--show-current"])).stdout.trim();
  if (!head || !branch) throw fail("No committed branch", 409);
  const id = crypto.randomUUID(), dir = path.join(home, folder);
  await fs.mkdir(dir, { recursive: true });
  const file = id + ".bundle", target = path.join(dir, file);
  await git(repo, ["bundle", "create", target, "--all"]);
  await execFile("git", ["bundle", "verify", target], { cwd: repo, windowsHide: true });
  const bytes = await fs.readFile(target);
  const artifact = { id, type: folder, repo: path.basename(repo), branch, head, file, bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"), createdAt: new Date().toISOString() };
  await fs.writeFile(path.join(dir, id + ".json"), JSON.stringify(artifact, null, 2) + "\n", { flag: "wx" });
  return artifact;
}

export function createForgeServer({ home = DEFAULT_HOME } = {}) {
  const data = path.resolve(home), reposRoot = path.join(data, "repos");
  return http.createServer(async (req, res) => {
    try {
      localOnly(req);
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, name: "HeavenzFire Forge", version: "0.2.0", mode: "offline-local" });
      if (req.method === "GET" && url.pathname === "/") {
        const html = await fs.readFile(path.join(HERE, "public", "index.html"), "utf8");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" }); return res.end(html);
      }
      if (req.method === "GET" && url.pathname === "/app.js") {
        const js = await fs.readFile(path.join(HERE, "public", "app.js"), "utf8");
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }); return res.end(js);
      }
      if (req.method === "GET" && url.pathname === "/api/repos") {
        await fs.mkdir(reposRoot, { recursive: true });
        const repos = [];
        for (const e of await fs.readdir(reposRoot, { withFileTypes: true })) if (e.isDirectory() && slugOK(e.name)) {
          const repo = path.join(reposRoot, e.name);
          try { repos.push({ slug: e.name, branch: (await git(repo, ["branch", "--show-current"])).stdout.trim(), head: (await git(repo, ["rev-parse", "HEAD"])).stdout.trim() }); } catch {}
        }
        return json(res, 200, { repos });
      }
      if (req.method === "POST" && url.pathname === "/api/repos") {
        const b = await body(req), name = String(b.name || "New Project").trim().slice(0, 80);
        const slug = String(b.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).slice(0, 48);
        if (!slugOK(slug)) throw fail("Use a lowercase hyphenated repository name");
        await fs.mkdir(reposRoot, { recursive: true });
        const repo = path.join(reposRoot, slug);
        try { await fs.mkdir(repo); } catch (e) { if (e.code === "EEXIST") throw fail("Repository already exists", 409); throw e; }
        try {
          const safe = name.replace(/[&<>\\"']/g, "");
          await fs.mkdir(path.join(repo, "src"));
          await fs.writeFile(path.join(repo, "README.md"), "# " + name + "\n\nCreated locally with HeavenzFire Forge.\n", { flag: "wx" });
          await fs.writeFile(path.join(repo, ".gitignore"), "dist/\n", { flag: "wx" });
          await fs.writeFile(path.join(repo, "forge.json"), JSON.stringify({ schema: "heavenzfire.forge-project.v1", build: { type: "static-copy", source: "src", output: "dist" } }, null, 2) + "\n", { flag: "wx" });
          await fs.writeFile(path.join(repo, "src", "index.html"), "<!doctype html>\n<html lang=\"en\"><meta charset=\"utf-8\"><title>" + safe + "</title><body><h1>" + safe + "</h1><p>Built offline with HeavenzFire Forge.</p></body></html>\n", { flag: "wx" });
          await git(repo, ["init", "--initial-branch=forge/initial"]);
          await git(repo, ["-c", "user.name=Forge Local User", "-c", "user.email=forge@localhost", "add", "--all"]);
          await git(repo, ["-c", "user.name=Forge Local User", "-c", "user.email=forge@localhost", "commit", "-m", "Initial Forge project"]);
          return json(res, 201, { ok: true, repo: { slug, branch: "forge/initial", head: (await git(repo, ["rev-parse", "HEAD"])).stdout.trim() } });
        } catch (e) { await fs.rm(repo, { recursive: true, force: true }); throw e; }
      }
      const fm = url.pathname.match(/^\/api\/repos\/([a-z0-9-]+)\/files$/);
      if (fm && req.method === "GET") {
        const repo = await getRepo(data, fm[1]), rel = url.searchParams.get("path") || "README.md", file = await safeFile(repo, rel);
        const st = await fs.stat(file); if (!st.isFile()) throw fail("Not a file");
        if (st.size > MAX_FILE) throw fail("File exceeds 1 MiB", 413);
        return json(res, 200, { path: rel, content: await fs.readFile(file, "utf8") });
      }
      if (fm && req.method === "PUT") {
        const repo = await getRepo(data, fm[1]), b = await body(req);
        if (typeof b.path !== "string" || typeof b.content !== "string") throw fail("path and string content required");
        if (Buffer.byteLength(b.content, "utf8") > MAX_FILE) throw fail("File exceeds 1 MiB", 413);
        const file = await safeFile(repo, b.path, true);
        await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, b.content, "utf8");
        return json(res, 200, { ok: true, path: b.path, bytes: Buffer.byteLength(b.content, "utf8") });
      }
      const am = url.pathname.match(/^\/api\/repos\/([a-z0-9-]+)\/(commit|build|preserve|distribute)$/);
      if (am && req.method === "POST") {
        const [, slug, op] = am, repo = await getRepo(data, slug);
        if (op === "commit") {
          await filesUnder(repo);
          if ((await git(repo, ["status", "--porcelain", "--untracked-files=all"])).stdout.trim() === "") throw fail("Nothing to commit", 409);
          await git(repo, ["add", "--all"]);
          await git(repo, ["-c", "user.name=Forge Local User", "-c", "user.email=forge@localhost", "commit", "-m", "Forge checkpoint"]);
          return json(res, 200, { ok: true, branch: (await git(repo, ["branch", "--show-current"])).stdout.trim(), head: (await git(repo, ["rev-parse", "HEAD"])).stdout.trim() });
        }
        if (op === "build") {
          const m = JSON.parse(await fs.readFile(path.join(repo, "forge.json"), "utf8"));
          if (m.schema !== "heavenzfire.forge-project.v1" || m.build?.type !== "static-copy" || m.build.source !== "src" || m.build.output !== "dist") throw fail("Unsupported build manifest", 422);
          const src = path.join(repo, "src"), out = path.join(repo, "dist"), items = await filesUnder(src);
          const total = items.reduce((n, f) => n + f.size, 0);
          if (!items.length || total > 16 * 1024 * 1024) throw fail("Build needs source files and is limited to 16 MiB", 422);
          await fs.rm(out, { recursive: true, force: true }); await fs.mkdir(out, { recursive: true });
          const records = [];
          for (const item of items) {
            const target = path.join(out, item.rel); await fs.mkdir(path.dirname(target), { recursive: true });
            const bytes = await fs.readFile(item.full); await fs.writeFile(target, bytes, { flag: "wx" });
            records.push({ path: item.rel, bytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") });
          }
          await fs.writeFile(path.join(out, "forge-build.json"), JSON.stringify({ schema: "heavenzfire.forge-build.v1", builder: "static-copy", files: records, totalBytes: total }, null, 2) + "\n", { flag: "wx" });
          return json(res, 200, { ok: true, output: "dist", files: records.length, bytes: total, sha256: crypto.createHash("sha256").update(JSON.stringify(records)).digest("hex") });
        }
        if (op === "preserve") return json(res, 201, { ok: true, artifact: await bundle(repo, data, "preservation") });
        if (op === "distribute") return json(res, 201, { ok: true, artifact: await bundle(repo, data, "exports") });
      }
      const dm = url.pathname.match(/^\/api\/artifacts\/([0-9a-f-]{36})$/);
      if (dm && req.method === "GET") {
        const id = dm[1]; let artifact, file;
        for (const folder of ["exports", "preservation"]) {
          const dir = path.join(data, folder);
          try { artifact = JSON.parse(await fs.readFile(path.join(dir, id + ".json"), "utf8")); file = path.join(dir, artifact.file); break; } catch {}
        }
        if (!artifact || artifact.id !== id || artifact.file !== id + ".bundle") throw fail("Artifact not found", 404);
        const bytes = await fs.readFile(file);
        if (crypto.createHash("sha256").update(bytes).digest("hex") !== artifact.sha256) throw fail("Artifact integrity check failed", 500);
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes.length, "content-disposition": "attachment; filename=\"" + artifact.repo + "-" + id + ".bundle\"", "cache-control": "no-store", "x-content-type-options": "nosniff" });
        return res.end(bytes);
      }
      return json(res, 404, { error: "Not found" });
    } catch (e) {
      const status = e.status || (e.code === "ENOENT" ? 404 : 500);
      return json(res, status, { error: status >= 500 ? "Forge operation failed" : e.message });
    }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.FORGE_HOST || "127.0.0.1";
  if (!["127.0.0.1", "::1", "localhost"].includes(host)) { process.stderr.write("Forge M1 is loopback-only.\n"); process.exit(2); }
  const port = Number(process.env.FORGE_PORT || 8787), home = process.env.FORGE_HOME || DEFAULT_HOME;
  createForgeServer({ home }).listen(port, host, () => process.stdout.write("HeavenzFire Forge M1 listening at http://" + host + ":" + port + "\nData home: " + path.resolve(home) + "\n"));
}
