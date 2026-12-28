'use strict';
const BRIDGE_URL = 'ws://127.0.0.1:18796/bridge';
const MAX_TEXT = 50000;
let socket = null, authenticated = false, retryMs = 1000, retryTimer = null;
const counts = { tabsRead: 0, tabsNavigated: 0, tabsDenied: 0, requestsFailed: 0, redirects: 0 };
const err = (code, message) => ({ ok: false, error: { code, message } });
function supported(raw) {
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return u;
  } catch { return null; }
}
async function record(patch) {
  for (const [key, value] of Object.entries(patch)) counts[key] = (counts[key] || 0) + value;
  await chrome.storage.local.set({ bridgeCounts: counts });
}
async function tabById(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) throw Object.assign(new Error('tabId must be a non-negative integer.'), { code: 'INVALID_TAB_ID' });
  try { return await chrome.tabs.get(tabId); }
  catch { throw Object.assign(new Error('Tab not found.'), { code: 'TAB_NOT_FOUND' }); }
}
function requireWebUrl(raw, field) {
  const u = supported(raw);
  if (!u) throw Object.assign(new Error(field + ' must be an HTTP(S) URL without embedded credentials.'), { code: 'UNSUPPORTED_URL' });
  return u.href;
}
async function listTabs() {
  const tabs = await chrome.tabs.query({});
  const visible = [];
  for (const t of tabs) {
    const url = t.url || '';
    if (!supported(url) || !Number.isInteger(t.id)) continue;
    visible.push({ tabId: t.id, windowId: t.windowId, active: !!t.active, title: String(t.title || '').slice(0, 500), url });
  }
  return { tabs: visible };
}
async function readTab(args) {
  const tab = await tabById(args.tabId);
  const before = requireWebUrl(tab.url, 'Current tab URL');
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  const response = await chrome.tabs.sendMessage(tab.id, { type: 'HF_READ_VISIBLE_TEXT' });
  const after = await tabById(tab.id);
  const finalUrl = requireWebUrl(after.url, 'Final tab URL');
  if (before !== finalUrl || !response || response.ok !== true || response.url !== finalUrl) {
    throw Object.assign(new Error('Tab changed during read; content discarded.'), { code: 'NAVIGATION_RACE' });
  }
  await record({ tabsRead: 1 });
  return { tabId: tab.id, url: finalUrl, title: response.title, text: String(response.text || '').slice(0, MAX_TEXT), truncated: !!response.truncated };
}
function waitForNavigation(tabId, initialUrl, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (error, tab) => {
      if (done) return;
      done = true; clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpdated);
      error ? reject(error) : resolve(tab);
    };
    const onUpdated = (id, change, tab) => {
      if (id !== tabId) return;
      if (change.url) {
        if (!supported(change.url)) finish(Object.assign(new Error('Redirect left supported HTTP(S) web URLs.'), { code: 'REDIRECT_DENIED' }));
        else if (change.url !== initialUrl) record({ redirects: 1 }).catch(() => {});
      }
      if (change.status === 'complete') finish(null, tab);
    };
    const timer = setTimeout(() => finish(Object.assign(new Error('Navigation timed out.'), { code: 'NAVIGATION_TIMEOUT' })), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}
async function navigateTab(args) {
  const tab = await tabById(args.tabId);
  requireWebUrl(tab.url, 'Current tab URL');
  const target = requireWebUrl(args.url, 'Target URL');
  await chrome.tabs.update(tab.id, { url: target });
  const finalTab = await waitForNavigation(tab.id, target);
  const finalUrl = requireWebUrl(finalTab.url, 'Final redirect URL');
  await record({ tabsNavigated: 1 });
  return { tabId: tab.id, requestedUrl: target, finalUrl, redirected: target !== finalUrl };
}
async function dispatch(message) {
  if (!message || typeof message.requestId !== 'string' || typeof message.method !== 'string') return err('INVALID_REQUEST', 'Malformed bridge request.');
  try {
    if (message.method === 'list_tabs') return { ok: true, data: await listTabs() };
    if (message.method === 'read_tab') return { ok: true, data: await readTab(message.args || {}) };
    if (message.method === 'navigate_tab') return { ok: true, data: await navigateTab(message.args || {}) };
    return err('UNKNOWN_METHOD', 'Unknown browser bridge method.');
  } catch (e) {
    if (['UNSUPPORTED_URL', 'REDIRECT_DENIED', 'TAB_NOT_FOUND'].includes(e.code)) await record({ tabsDenied: 1 });
    else await record({ requestsFailed: 1 });
    return err(e.code || 'BRIDGE_FAILURE', String(e.message || 'Bridge operation failed.').slice(0, 240));
  }
}
async function hmac(token, nonce) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(nonce));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function scheduleReconnect() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, retryMs);
  retryMs = Math.min(30000, retryMs * 2);
}
async function connect() {
  const { bridgeToken = '' } = await chrome.storage.local.get('bridgeToken');
  if (bridgeToken.length < 32) { scheduleReconnect(); return; }
  try {
    socket = new WebSocket(BRIDGE_URL);
    socket.onopen = () => { authenticated = false; };
    socket.onmessage = async event => {
      let m; try { m = JSON.parse(event.data); } catch { socket.close(); return; }
      if (m.type === 'challenge') {
        try { socket.send(JSON.stringify({ type: 'authenticate', proof: await hmac(bridgeToken, m.nonce) })); }
        catch { socket.close(); }
      } else if (m.type === 'ready') { authenticated = true; retryMs = 1000; }
      else if (m.type === 'request' && authenticated) {
        const result = await dispatch(m);
        if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'response', requestId: m.requestId, result }));
      }
    };
    socket.onclose = () => { socket = null; authenticated = false; scheduleReconnect(); };
    socket.onerror = () => { try { socket.close(); } catch {} };
  } catch { scheduleReconnect(); }
}
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('hf-bridge-keepalive', { periodInMinutes: 0.4 }));
chrome.runtime.onStartup.addListener(() => connect());
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'hf-bridge-keepalive' && (!socket || socket.readyState !== WebSocket.OPEN)) connect(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.bridgeToken) {
    if (socket) socket.close();
    socket = null; authenticated = false;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    connect();
  }
});
connect();
