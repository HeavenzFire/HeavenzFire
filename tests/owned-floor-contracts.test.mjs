import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "../cloudflare/owned-floor-worker.mjs";
const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

test("ZDH admission is single-worker and fail-fast", async () => {
  const policy = await readJson("../config/owned-floor-admission.json");
  assert.equal(policy.scheduler.max_concurrent_inferences, 1);
  assert.equal(policy.scheduler.queue_enabled, false);
  assert.equal(policy.scheduler.require_receipt_readback_before_next, true);
});
test("Dots brains have explicit model/provider identities", async () => {
  const registry = await readJson("../config/dots-brains.json");
  assert.ok(registry.brains.length >= 1);
  for (const brain of registry.brains) {
    assert.ok(brain.agent_id && brain.role && brain.model && brain.provider);
  }
  assert.equal(registry.execution.concurrency, 1);
  assert.equal(registry.accounting.require_receipt_readback, true);
});
test("receipt schema requires hashes, model identity and readback evidence", async () => {
  const schema = await readJson("../contracts/inference-receipt.schema.json");
  for (const key of ["receipt_id","request_id","agent_id","provider","model","latency_ms","prompt_sha256","output_sha256","readback_verified"]) {
    assert.ok(schema.required.includes(key), "missing " + key);
  }
});
test("edge health reports configuration state without secret values", async () => {
  const response = await worker.fetch(new Request("https://edge.example/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.dispatch_configured, false);
});
test("edge dispatch rejects unauthenticated calls", async () => {
  const response = await worker.fetch(new Request("https://edge.example/v1/dispatch", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({})
  }), {
    HF_DISPATCH_TOKEN: "test-only", SUPABASE_URL: "https://db.example",
    SUPABASE_SERVICE_ROLE_KEY: "test-only", ZDH_DISPATCH_URL: "https://zdh.example",
    ZDH_DISPATCH_TOKEN: "test-only"
  });
  assert.equal(response.status, 401);
});
