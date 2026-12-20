import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const here = path.dirname(new URL(import.meta.url).pathname);
const registry = JSON.parse(fs.readFileSync(path.join(here, "registry.json"), "utf8"));
const idPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const ids = new Set();
const aliases = new Map();
let records = 0;

assert.equal(registry.schemaVersion, "1.0.0");
assert.equal(registry.canonicalAuthority.owner, "Zach");
assert.equal(registry.mergePolicy.mergeAuthorized, false);
assert.equal(registry.mergePolicy.targetBranch, "main");

for (const collection of registry.collections) {
  assert.ok(collection.collectionId);
  for (const record of collection.records) {
    records++;
    assert.match(record.id, idPattern, "invalid id: " + record.id);
    assert.ok(!ids.has(record.id), "duplicate record id: " + record.id);
    ids.add(record.id);
    assert.equal(record.collection, collection.collectionId);
    assert.ok(record.sourceProvenance && record.sourceProvenance.classification, "missing source provenance: " + record.id);
    assert.ok(record.zachCanon && ["unconfirmed", "approved", "rejected"].includes(record.zachCanon.status));
    if (record.zachCanon.status === "approved") {
      assert.ok(record.zachCanon.approvalRef, "approved record lacks approval reference: " + record.id);
      assert.ok(record.artwork && record.artwork.svg, "approved record lacks SVG: " + record.id);
    }
    for (const alias of record.aliases || []) {
      const key = alias.normalize("NFC").toLocaleLowerCase("und");
      assert.ok(!aliases.has(key), "alias collision: " + alias);
      assert.ok(!ids.has(key), "alias collides with ID: " + alias);
      aliases.set(key, record.id);
    }
    if (!record.artwork || record.artwork.svg == null) {
      assert.notEqual(record.zachCanon.status, "approved", "missing SVG cannot be approved: " + record.id);
    }
  }
}
assert.ok(registry.collections.some(c => c.collectionId === "jeu"));
assert.ok(registry.collections.some(c => c.collectionId === "queens-pantheon"));
console.log(JSON.stringify({status:"PASS",records,uniqueIds:ids.size,uniqueAliases:aliases.size,jeuRecords:registry.collections.find(c=>c.collectionId==="jeu").records.length}, null, 2));
