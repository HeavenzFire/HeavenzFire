import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const arrivals = [];

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    res.setHeader("Cache-Control", "no-store");

    if (url.pathname.startsWith("/telemetry/")) {
      arrivals.push({
        method: req.method,
        path: url.pathname,
        at: new Date().toISOString()
      });
      req.resume();
      res.writeHead(204);
      return res.end();
    }

    if (url.pathname === "/__test/arrivals") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(arrivals));
    }

    if (url.pathname === "/__test/reset" && req.method === "POST") {
      arrivals.length = 0;
      res.writeHead(204);
      return res.end();
    }

    if (url.pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, service: "integrity-lab" }));
    }

    if (url.pathname === "/api/profile-test") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ authenticated: false, test: true }));
    }

    if (url.pathname === "/api/echo" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ received: body }));
    }

    if (url.pathname === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Connection": "keep-alive"
      });
      res.write("event: ready\\ndata: integrity-lab\\n\\n");
      return setTimeout(() => res.end(), 250);
    }

    const relative = normalize(decodeURIComponent(url.pathname))
      .replace(/^([.][.][/\\\\])+/, "")
      .replace(/^[/\\\\]+/, "");
    const path = join(root, relative || "index.html");

    try {
      const body = await readFile(path);
      res.writeHead(200, {
        "Content-Type": mime[extname(path)] || "application/octet-stream"
      });
      res.end(body);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8787);
  createServer().listen(port, "127.0.0.1", () => {
    console.log(`Integrity Lab: http://127.0.0.1:${port}`);
  });
}
