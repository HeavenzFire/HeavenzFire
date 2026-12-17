/* Page-facing bridge: no page data collection and no network access. */
(() => {
  if (globalThis.__SOPHIA_HF_BRIDGE__) return;
  Object.defineProperty(globalThis, "__SOPHIA_HF_BRIDGE__", {value: true, configurable: false});
  chrome.runtime.sendMessage({type: "SOPHIA_HELLO"}, response => {
    // A connection acknowledgement is informational and never grants authority.
    void response;
  });
})();
