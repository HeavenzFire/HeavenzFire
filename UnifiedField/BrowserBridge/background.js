'use strict';

async function inspectPageServiceWorkers(tabId) {
  if (!Number.isInteger(tabId)) throw new Error('A valid inspected tab ID is required.');
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: async () => {
      if (!('serviceWorker' in navigator)) {
        return { supported: false, controller: null, registrations: [] };
      }
      const summarize = worker => worker ? {
        scriptURL: worker.scriptURL,
        state: worker.state
      } : null;
      const registrations = await navigator.serviceWorker.getRegistrations();
      return {
        supported: true,
        controller: summarize(navigator.serviceWorker.controller),
        registrations: registrations.map(registration => ({
          scope: registration.scope,
          updateViaCache: registration.updateViaCache,
          installing: summarize(registration.installing),
          waiting: summarize(registration.waiting),
          active: summarize(registration.active)
        }))
      };
    }
  });
  return results && results[0] ? results[0].result : null;
}

async function getLocalBridgeHealth() {
  async function check(url) {
    try {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(2500) });
      const data = await response.json();
      return { reachable: response.ok, httpStatus: response.status, data };
    } catch (error) {
      return { reachable: false, error: String(error && error.message || error).slice(0, 180) };
    }
  }
  const [browserBridge, snapshotBridge] = await Promise.all([
    check('http://127.0.0.1:18795/health'),
    check('http://127.0.0.1:18995/health')
  ]);
  return { browserBridge, snapshotBridge };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') return;

  if (message.type === 'HF_DOWNLOAD' && typeof message.url === 'string') {
    let url;
    try { url = new URL(message.url); } catch {
      sendResponse({ ok: false, error: 'Invalid URL.' });
      return;
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      sendResponse({ ok: false, error: 'Only HTTP(S) downloads are allowed.' });
      return;
    }
    const filename = String(message.filename || 'heavenzfire-asset')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120);
    chrome.downloads.download({ url: url.href, filename, saveAs: true }, downloadId => {
      const error = chrome.runtime.lastError;
      sendResponse(error ? { ok: false, error: error.message } : { ok: true, downloadId });
    });
    return true;
  }

  if (message.type === 'HF_DEVTOOLS_SERVICE_WORKERS') {
    inspectPageServiceWorkers(message.tabId)
      .then(data => sendResponse({ ok: true, data }))
      .catch(error => sendResponse({
        ok: false,
        error: String(error && error.message || error).slice(0, 240)
      }));
    return true;
  }

  if (message.type === 'HF_DEVTOOLS_RUNTIME_STATUS') {
    const manifest = chrome.runtime.getManifest();
    sendResponse({
      ok: true,
      data: {
        extensionId: chrome.runtime.id,
        version: manifest.version,
        serviceWorker: 'responding',
        checkedAt: new Date().toISOString()
      }
    });
    return;
  }

  if (message.type === 'HF_DEVTOOLS_BRIDGE_HEALTH') {
    getLocalBridgeHealth()
      .then(data => sendResponse({ ok: true, data }))
      .catch(error => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message.type === 'HF_DEVTOOLS_PUBLISH_SNAPSHOT') {
    const snapshot = message.snapshot;
    if (!snapshot || snapshot.schema !== 'heavenzfire.devtools-snapshot.v1') {
      sendResponse({ ok: false, error: 'Unsupported DevTools snapshot schema.' });
      return;
    }
    let serialized;
    try { serialized = JSON.stringify(snapshot); } catch {
      sendResponse({ ok: false, error: 'Snapshot could not be serialized.' });
      return;
    }
    if (serialized.length > 1500000) {
      sendResponse({ ok: false, error: 'Snapshot exceeds the 1.5 MB transfer limit.' });
      return;
    }
    fetch('http://127.0.0.1:18995/api/devtools/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: serialized,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000)
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) {
        sendResponse({ ok: false, error: String(data.error || ('Local bridge HTTP ' + response.status)) });
        return;
      }
      sendResponse({ ok: true, digest: data.digest, bytes: data.bytes, receivedAt: data.receivedAt });
    }).catch(error => sendResponse({
      ok: false,
      error: 'Local bridge unavailable: ' + String(error && error.message || error).slice(0, 180)
    }));
    return true;
  }

});

chrome.runtime.onInstalled.addListener(() => {
  console.info('[HeavenzFire] DevTools bridge service worker installed; no telemetry enabled.');
});