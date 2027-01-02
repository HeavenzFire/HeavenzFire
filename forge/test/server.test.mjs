import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createForgeServer } from "../server.mjs";

async function withServer(run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "hf-forge-"));
  await fs.mkdir(path.join(root, "src"));
  await fs.writeFile(path.join(root, "src", "hello.js"), "export const hello = 'world';\n");
  await fs.mkdir(path.join(root, ".git"));
  await fs.writeFile(path.join(root, ".env"), "SHOULD_NOT_LEAK=true");
  const server = createForgeServer({ workspaceRoot: root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try { await run(`http://127.0.0.1:${address.port}`, root); }
  finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(root, { recursive: true, force: true });
  }
}

test("health endpoint identifies local-first Forge", async () => withServer(async (base) => {
  const response = await fetch(base + "/api/health");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).name, "HeavenzFire Forge");
}));

test("workspace listing hides git and environment files", async () => withServer(async (base) => {
  const response = await fetch(base + "/api/workspace");
  const data = await response.json();
  assert.deepEqual(data.entries.map((entry) => entry.name), ["src"]);
}));

test("file endpoint reads and saves workspace files", async () => withServer(async (base, root) => {
  const read = await fetch(base + "/api/file?path=src%2Fhello.js");
  assert.equal((await read.json()).content, "export const hello = 'world';\n");
  const save = await fetch(base + "/api/file", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: "src/hello.js", content: "export const hello = 'Forge';\n" })
  });
  assert.equal(save.status, 200);
  assert.match(await fs.readFile(path.join(root, "src", "hello.js"), "utf8"), /Forge/);
}));

test("saving shorter content truncates the previous file", async () => withServer(async (base) => {
  const response = await fetch(base + "/api/file", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: "src/hello.js", content: "x" })
  });
  assert.equal(response.status, 200);
  const read = await fetch(base + "/api/file?path=src%2Fhello.js");
  assert.equal((await read.json()).content, "x");
}));

test("workspace API rejects traversal and protected paths", async () => withServer(async (base) => {
  for (const pathValue of ["../outside", ".git/config", ".env", ".env.test", "private.pem"]) {
    const response = await fetch(base + "/api/file?path=" + encodeURIComponent(pathValue));
    assert.ok([400, 403].includes(response.status), pathValue + " must be rejected");
  }
}));

test("workspace API rejects unknown routes", async () => withServer(async (base) => {
  const response = await fetch(base + "/api/nope");
  assert.equal(response.status, 404);
}));
