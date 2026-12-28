'use strict';
const tokenInput = document.getElementById('token');
const status = document.getElementById('status');
const dotsTokenInput = document.getElementById('dots-token');
const consoleEnabled = document.getElementById('console-enabled');
chrome.storage.local.get('bridgeToken').then(v => { tokenInput.value = v.bridgeToken || ''; });
chrome.storage.session.get(['consoleAccessEnabled', 'dotsApiToken']).then(v => {
  consoleEnabled.checked = v.consoleAccessEnabled === true;
  status.textContent = v.dotsApiToken ? 'Dots token configured for this browser session.' : 'Console access is disabled until a Dots token is supplied and an owner-signed task is available.';
});
document.getElementById('save').addEventListener('click', async () => {
  const token = tokenInput.value.trim();
  if (token.length < 32) { status.textContent = 'Bridge secret must be at least 32 characters.'; return; }
  await chrome.storage.local.set({ bridgeToken: token });
  status.textContent = 'Pairing secret saved. Start/restart the local MCP server to pair.';
});
document.getElementById('save-console').addEventListener('click', async () => {
  const entered = dotsTokenInput.value.trim();
  const current = await chrome.storage.session.get('dotsApiToken');
  const token = entered || current.dotsApiToken || '';
  if (token.length < 32) { status.textContent = 'Dots API token must contain at least 32 characters.'; return; }
  if (consoleEnabled.checked && !window.confirm('Enable console capture? The extension will attach Chrome debugger only for a currently valid Dots owner-signed browser_console task bound to one tab and origin. Console events stay in this browser session.')) return;
  await chrome.storage.session.set({ dotsApiToken: token, consoleAccessEnabled: consoleEnabled.checked });
  dotsTokenInput.value = '';
  status.textContent = consoleEnabled.checked ? 'Console orchestrator enabled. No console access occurs without a valid signed Dots task.' : 'Console orchestrator disabled.';
});
document.getElementById('revoke-console').addEventListener('click', async () => {
  await chrome.storage.session.set({ consoleAccessEnabled: false });
  consoleEnabled.checked = false;
  status.textContent = 'Revocation requested. The background worker will detach and terminally close any active Dots lease.';
});
