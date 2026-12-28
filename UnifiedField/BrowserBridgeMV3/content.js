'use strict';
// Injected on demand by the extension worker. Visible document text only.
// Never reads cookies, web storage, form controls, password fields, headers,
// page globals, authorization state, or browser profile data.
(() => {
  if (globalThis.__HF_VISIBLE_TEXT_ADAPTER__) return;
  globalThis.__HF_VISIBLE_TEXT_ADAPTER__ = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'HF_READ_VISIBLE_TEXT') return;
    try {
      const bodyText = document.body ? document.body.innerText : '';
      sendResponse({
        ok: true, url: location.href, title: String(document.title || '').slice(0, 500),
        text: String(bodyText).slice(0, 50000), truncated: bodyText.length > 50000
      });
    } catch {
      sendResponse({ ok: false, code: 'READ_FAILED', message: 'Visible page text unavailable.' });
    }
  });
})();
