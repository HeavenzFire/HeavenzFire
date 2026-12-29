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
  for (const brain of registry.brains) assert.ok(brain.agent_id && brain.role && brain.model && brain.provider);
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
test("receipt verifier requires external Supabase readback before marking verified", async () => {
  const script = await readFile(new URL("../scripts/Write-VerifyInferenceReceipt.ps1", import.meta.url), "utf8");
  assert.match(script, /record_inference_receipt/);
  assert.match(script, /owned_floor_inference_receipts\?receipt_id=/);
  assert.match(script, /RECEIPT_FINAL_READBACK_FAILED/);
  assert.match(script, /readback_verified/);
  assert.match(script, /started_at.*completed_at.*latency_ms/);
  assert.ok(script.indexOf("RECEIPT_FINAL_READBACK_FAILED") < script.indexOf("Set-Content -LiteralPath $ReceiptPath"));
});
test("Dots accounting separates attempted invocations from verified completions", async () => {
  const registry = await readJson("../config/dots-brains.json");
  assert.equal(registry.accounting.count_each_actual_provider_invocation, true);
  assert.equal(registry.accounting.completed_receipt_count_requires, "completed_and_readback_verified");
});
test("private runner-control template is branch-only and single-worker", async () => {
  const policy = await readJson("../private-runner-control-template/runner-policy.example.json");
  const workflow = await readFile(new URL("../private-runner-control-template/.github/workflows/private-zdh-control.yml", import.meta.url), "utf8");
  assert.equal(policy.admission.max_concurrent_inferences, 1);
  assert.equal(policy.admission.queue_enabled, false);
  assert.equal(policy.execution.workflow_dispatch_only, true);
  assert.match(workflow, /refs\/heads\/feat\/owned-floor-contracts/);
  assert.match(workflow, /concurrency:/);
  assert.ok(workflow.includes("runner-policy.example.json"));
  const admission = await readFile(new URL("../private-runner-control-template/scripts/Test-OwnedFloorAdmission.ps1", import.meta.url), "utf8");
  assert.match(admission, /totalMb -lt 6144/);
  assert.match(admission, /totalMb -gt 10240/);
  assert.match(admission, /max_concurrent_inferences = 1/);
  assert.match(admission, /queue_enabled = \$false/);
});
