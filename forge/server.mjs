import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_FILE_BYTES = 1024 * 1024;
const BLOCKED_SEGMENTS = new Set([".git", "node_modules", ".ssh"]);
const BLOCKED_NAMES = new Set([".npmrc", ".pypirc", ".dockerconfigjson", "credentials", "id_rsa", "id_ed25519"]);

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative));
}

async function safeWorkspacePath(root, requested, { mustExist = true } = {}) {
  if (typeof requested !== "string" || requested.length === 0 || requested.includes("\\") || requested.includes("\0")) {
    throw Object.assign(new Error("Invalid workspace path"), { status: 400 });
  }
  const segments = requested.split("/").filter(Boolean);
  if (segments.some((part) => part === "." || part === ".." || BLOCKED_SEGMENTS.has(part) || BLOCKED_NAMES.has(part) || part.startsWith(".env") || [".pem", ".key", ".p12", ".pfx", ".secret"].some((suffix) => part.toLowerCase().endsWith(suffix)))) {
    throw Object.assign(new Error("Workspace path is not permitted"), { status: 403 });
  }
  const candidate = path.resolve(root, ...segments);
  if (!inside(root, candidate)) throw Object.assign(new Error("Path escapes workspace"), { status: 403 });

  let cursor = root;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    try {
      const stat = await fs.lstat(cursor);
      if (stat.isSymbolicLink()) throw Object.assign(new Error("Symbolic links are not permitted in the workspace API"), { status: 403 });
    } catch (error) {
      if (error.code === "ENOENT" && !mustExist) break;
      throw error;
    }
  }
  return candidate;
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > MAX_FILE_BYTES + 16 * 1024) {
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Expected a JSON request body"), { status: 400 });
  }
}

export function createForgeServer({ workspaceRoot = process.cwd() } = {}) {
  const root = path.resolve(workspaceRoot);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/api/health") {
        return send(res, 200, { ok: true, name: "HeavenzFire Forge", version: "0.1.0", mode: "local-first" });
      }

      if (req.method === "GET" && url.pathname === "/api/workspace") {
        const requested = url.searchParams.get("path") || "";
        const dir = requested ? await safeWorkspacePath(root, requested) : root;
        const stat = await fs.stat(dir);
        if (!stat.isDirectory()) return send(res, 400, { error: "Path is not a directory" });
        const entries = await fs.readdir(dir, { withFileTypes: true });
        const visible = entries
          .filter((entry) => !BLOCKED_SEGMENTS.has(entry.name) && !BLOCKED_NAMES.has(entry.name) && !entry.name.startsWith("."))
          .map((entry) => ({ name: entry.name, type: entry.isDirectory() ? "directory" : entry.isFile() ? "file" : "other" }))
          .filter((entry) => entry.type !== "other")
          .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === "directory" ? -1 : 1);
        return send(res, 200, { path: requested, entries: visible });
      }

      if (req.method === "GET" && url.pathname === "/api/file") {
        const requested = url.searchParams.get("path");
        const file = await safeWorkspacePath(root, requested);
        const stat = await fs.stat(file);
        if (!stat.isFile()) return send(res, 400, { error: "Path is not a file" });
        if (stat.size > MAX_FILE_BYTES) return send(res, 413, { error: "File exceeds the 1 MiB editor limit" });
        const content = await fs.readFile(file, "utf8");
        return send(res, 200, { path: requested, content });
      }

      if (req.method === "PUT" && url.pathname === "/api/file") {
        const body = await readJson(req);
        if (typeof body.path !== "string" || typeof body.content !== "string") {
          return send(res, 400, { error: "Both path and string content are required" });
        }
        if (Buffer.byteLength(body.content, "utf8") > MAX_FILE_BYTES) {
          return send(res, 413, { error: "File exceeds the 1 MiB editor limit" });
        }
        const file = await safeWorkspacePath(root, body.path);
        const stat = await fs.stat(file);
        if (!stat.isFile()) return send(res, 400, { error: "Path is not a file" });
        await fs.writeFile(file, body.content, { encoding: "utf8", flag: "w" });
        return send(res, 200, { ok: true, path: body.path, bytes: Buffer.byteLength(body.content, "utf8") });
      }

      if (req.method === "GET" && url.pathname === "/") {
        const html = await fs.readFile(path.join(HERE, "public", "index.html"), "utf8");
        return send(res, 200, html, "text/html; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname === "/app.js") {
        const js = await fs.readFile(path.join(HERE, "public", "app.js"), "utf8");
        return send(res, 200, js, "text/javascript; charset=utf-8");
      }
      return send(res, 404, { error: "Not found" });
    } catch (error) {
      const status = error.status || (error.code === "ENOENT" ? 404 : 500);
      return send(res, status, { error: status === 500 ? "Internal server error" : error.message });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.FORGE_HOST || "127.0.0.1";
  if (!["127.0.0.1", "::1", "localhost"].includes(host)) {
    console.error("Remote binding is disabled in this MVP. Use a hardened authenticated deployment gateway before exposing Forge.");
    process.exit(2);
  }
  const port = Number(process.env.FORGE_PORT || 8787);
  const workspaceRoot = process.env.FORGE_WORKSPACE || path.resolve(HERE, "..");
  const server = createForgeServer({ workspaceRoot });
  server.listen(port, host, () => {
    console.log(`HeavenzFire Forge listening at http://${host}:${port}`);
    console.log(`Workspace root: ${workspaceRoot}`);
  });
}
