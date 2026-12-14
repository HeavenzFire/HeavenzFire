/* Run: node --test tests/integrity-gatekeeper-diagnostics.test.cjs */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRegistry, allowedHooks } =
  require("../userscripts/integrity-gatekeeper/diagnostics.js");

test("registry starts with explicit unknown status for every supported hook", () => {
  const registry = createRegistry({}, "1.2.0");
  const report = registry.snapshot();
  assert.equal(report.version, "1.2.0");
  assert.deepEqual(Object.keys(report.hooks), [...allowedHooks]);
  for (const hook of allowedHooks) {
    assert.deepEqual(report.hooks[hook], {
      registered: false,
      comparisonAvailable: false,
      installed: false
    });
  }
});

test("installed status is based on wrapper identity without invoking the hook", () => {
  const target = {};
  const original = () => {};
  const wrapper = () => {};
  target.fetch = wrapper;
  const registry = createRegistry(target, "1.2.0");
  registry.register("fetch", original, wrapper, () => target.fetch);
  assert.equal(registry.snapshot().hooks.fetch.installed, true);
  target.fetch = original;
  assert.equal(registry.snapshot().hooks.fetch.installed, false);
});

test("unknown hook names and invalid getters are rejected", () => {
  const registry = createRegistry({}, "1.2.0");
  assert.throws(() => registry.register("beacon", null, () => {}, () => {}), /unknown hook/);
  assert.throws(() => registry.register("fetch", null, () => {}, null), /current must be a getter/);
});

test("getter exceptions produce unavailable comparison, not a false positive", () => {
  const registry = createRegistry({}, "1.2.0");
  registry.register("xhrSend", null, () => {}, () => {
    throw new Error("inaccessible");
  });
  assert.deepEqual(registry.snapshot().hooks.xhrSend, {
    registered: true,
    comparisonAvailable: false,
    installed: false
  });
});

test("snapshot and hook map are immutable", () => {
  const report = createRegistry({}, "1.2.0").snapshot();
  assert.equal(Object.isFrozen(report), true);
  assert.equal(Object.isFrozen(report.hooks), true);
  assert.equal(Object.isFrozen(report.hooks.fetch), true);
});
