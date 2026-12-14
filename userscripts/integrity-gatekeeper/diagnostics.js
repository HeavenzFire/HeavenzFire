/* Integrity Gatekeeper diagnostic registry.
 * Register wrappers only after the corresponding hook is installed.
 * No network activity; inspection is reference comparison only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && !root.__INTEGRITY_GATEKEEPER_DIAGNOSTICS__) {
    Object.defineProperty(root, "__INTEGRITY_GATEKEEPER_DIAGNOSTICS__", {
      value: api,
      configurable: false,
      enumerable: false,
      writable: false
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ALLOWED_HOOKS = Object.freeze([
    "fbq", "sendBeacon", "fetch", "xhrOpen", "xhrSend"
  ]);

  function createRegistry(target, version) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
      throw new TypeError("target must be an object");
    }
    const entries = new Map();

    function register(name, original, wrapper, current) {
      if (!ALLOWED_HOOKS.includes(name)) throw new TypeError("unknown hook: " + name);
      if (typeof current !== "function") throw new TypeError("current must be a getter");
      entries.set(name, { original, wrapper, current });
      return snapshot();
    }

    function snapshot() {
      const hooks = {};
      for (const name of ALLOWED_HOOKS) {
        const entry = entries.get(name);
        let installed = false;
        let comparisonAvailable = false;
        if (entry) {
          try {
            comparisonAvailable = true;
            installed = entry.current() === entry.wrapper;
          } catch (_) {
            comparisonAvailable = false;
          }
        }
        hooks[name] = Object.freeze({
          registered: Boolean(entry),
          comparisonAvailable,
          installed
        });
      }
      return Object.freeze({
        product: "Integrity Gatekeeper",
        version: String(version || "unknown"),
        hooks: Object.freeze(hooks)
      });
    }

    return Object.freeze({ register, snapshot });
  }

  return Object.freeze({ createRegistry, allowedHooks: ALLOWED_HOOKS });
});
