import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createAvatarStudioServer } from "../server.mjs";

test("loopback Avatar Studio serves health, imports a GLB, and returns its asset bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "hf-avatar-studio-"));
  const app = createAvatarStudioServer({ env: { PORT: "0", HF_AVATAR_STUDIO_DIR: directory } });
  const address = await app.listen(0);
  const base = "http://127.0.0.1:" + address.port;
  try {
    const health = await fetch(base + "/api/health");
    assert.equal(health.status, 200);
    const data = await health.json();
    assert.equal(data.service, "heavenzfire-avatar-studio");
    assert.equal(data.video.enabled, false);

    const glb = Buffer.concat([Buffer.from([0x67, 0x6c, 0x54, 0x46]), Buffer.alloc(20)]);
    const imported = await fetch(base + "/api/assets", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ name: "avatar.glb", contentBase64: glb.toString("base64") })
    });
    assert.equal(imported.status, 201);
    const payload = await imported.json();
    assert.equal(payload.asset.extension, "glb");
    assert.equal(payload.asset.previewable, true);

    const bytes = await fetch(base + payload.asset.fileUrl);
    assert.equal(bytes.status, 200);
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), glb);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("wrong Host headers are rejected", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "hf-avatar-studio-host-"));
  const app = createAvatarStudioServer({ env: { PORT: "0", HF_AVATAR_STUDIO_DIR: directory } });
  const address = await app.listen(0);
  try {
    const response = await fetch("http://127.0.0.1:" + address.port + "/api/health", {
      headers: { host: "example.com:" + address.port }
    });
    assert.equal(response.status, 403);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
