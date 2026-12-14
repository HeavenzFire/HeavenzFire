import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { webcrypto, generateKeyPairSync } from "node:crypto";
globalThis.crypto ??= webcrypto;
import {
  appendJournal, replayJournal, signCheckpoint, verifySignedCheckpoint,
  appendLocalAnchor, publishOfflineAnchors, compareAnchors, PQ_ALGORITHM, createNodeMlDsa65Provider
} from "../src/secure-ledger.mjs";

const rootWorker = { worker_id:"ledger.root", address:["macro:ledger"], parent_worker_id:null,
  level:"macro", capabilities_digest:"a".repeat(64), incarnation:1 };
const event = (type="worker.spawn", payload={child_worker_id:"child.1",requested_scope:["ledger:append"]}) =>
  ({ ledger_id:"ledger-test", worker:rootWorker, type, payload, correlation_id:"corr-1" });

async function temp(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(),"hf-ledger-"));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return dir;
}
function fakeProvider() {
  const secret = Buffer.from("test-only deterministic signing fixture");
  return {
    algorithm:PQ_ALGORITHM, keyId:"test-key",
    async sign(data) { return Buffer.from(await webcrypto.subtle.digest("SHA-256",Buffer.concat([secret,Buffer.from(data)]))); },
    async verify(data,signature) {
      const expected = Buffer.from(await webcrypto.subtle.digest("SHA-256",Buffer.concat([secret,Buffer.from(data)])));
      return expected.equals(Buffer.from(signature));
    }
  };
}

test("durable journal appends, fsyncs and replays a verified event chain",async t=>{
  const dir=await temp(t), file=path.join(dir,"ledger.jsonl");
  const a=await appendJournal(file,event(),{writerId:"writer-1"});
  const b=await appendJournal(file,event("task.start",{task_id:"T-1"}),{writerId:"writer-1"});
  const replay=await replayJournal(file,{expectedLedgerId:"ledger-test"});
  assert.equal(a.clock.sequence,1); assert.equal(b.clock.sequence,2);
  assert.equal(replay.verification.valid,true); assert.equal(replay.verification.count,2);
});
test("journal detects content tampering and incomplete crash tail",async t=>{
  const dir=await temp(t), file=path.join(dir,"ledger.jsonl");
  await appendJournal(file,event(),{writerId:"writer-1"});
  const raw=await readFile(file,"utf8");
  await writeFile(file,raw.replace("ledger:append","ledger:rewrite"));
  await assert.rejects(()=>replayJournal(file),/JOURNAL_INTEGRITY_FAILURE/);
  await writeFile(file,raw.trimEnd());
  await assert.rejects(()=>replayJournal(file),/JOURNAL_TRUNCATED/);
});
test("ML-DSA-65 provider contract signs and verifies offline checkpoints; rejects alteration",async t=>{
  const dir=await temp(t), file=path.join(dir,"ledger.jsonl"), anchors=path.join(dir,"anchors.jsonl");
  await appendJournal(file,event(),{writerId:"writer-1"});
  const {events}=await replayJournal(file), provider=fakeProvider();
  const signed=await signCheckpoint(events,provider);
  assert.equal((await verifySignedCheckpoint(signed,provider)).valid,true);
  const altered={...signed,checkpoint:{...signed.checkpoint,sequence:99}};
  assert.equal((await verifySignedCheckpoint(altered,provider)).valid,false);
  await appendLocalAnchor(anchors,signed);
  const published=await publishOfflineAnchors(anchors,{publish:async x=>x.checkpoint_hash},provider);
  assert.equal(published.published,1);
});
test("signature verification refuses classical or mismatched algorithms",async()=>{
  const result=await verifySignedCheckpoint({algorithm:"Ed25519"}, {algorithm:"Ed25519",keyId:"x",verify:async()=>true});
  assert.equal(result.valid,false);
});
test("anchor comparison detects fork, rollback and unanchored local progress",()=>{
  const base={protocol:"heavenzfire.anchor.v1",ledger_id:"L",sequence:4,head_hash:"a".repeat(64)};
  assert.equal(compareAnchors(base,{...base,head_hash:"b".repeat(64)}).status,"fork");
  assert.equal(compareAnchors(base,{...base,sequence:5}).status,"rollback");
  assert.equal(compareAnchors({...base,sequence:5},{...base,sequence:4}).status,"local_ahead");
  assert.equal(compareAnchors(base,{...base}).status,"anchored");
});
test("writer lock rejects a concurrent append instead of silently forking",async t=>{
  const dir=await temp(t), file=path.join(dir,"ledger.jsonl"), lock=file+".lock";
  await writeFile(lock,"held");
  await assert.rejects(()=>appendJournal(file,event(),{writerId:"writer-1"}),/LEDGER_LOCKED/);
});

let mlDsaKeyPair = null;
try { mlDsaKeyPair = generateKeyPairSync("ml-dsa-65"); } catch {}
test("OpenSSL ML-DSA-65 performs real signature verification when runtime supports it",
  { skip: mlDsaKeyPair ? false : "Node/OpenSSL runtime does not expose ML-DSA-65 key generation" },
  async () => {
    const provider = createNodeMlDsa65Provider({keyId:"ci-ml-dsa-key",privateKey:mlDsaKeyPair.privateKey,publicKey:mlDsaKeyPair.publicKey});
    const message = Buffer.from("heavenzfire.event.v1 offline checkpoint");
    const signature = await provider.sign(message);
    assert.equal(await provider.verify(message,signature),true);
    assert.equal(await provider.verify(Buffer.from("altered"),signature),false);
  });
