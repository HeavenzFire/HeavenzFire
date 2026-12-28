'use strict';
const tokenInput = document.getElementById('token');
const status = document.getElementById('status');
chrome.storage.local.get('bridgeToken').then(v => { tokenInput.value = v.bridgeToken || ''; });
document.getElementById('save').addEventListener('click', async () => {
  const token = tokenInput.value.trim();
  if (token.length < 32) { status.textContent = 'Secret must be at least 32 characters.'; return; }
  await chrome.storage.local.set({ bridgeToken: token });
  status.textContent = 'Pairing secret saved. Start/restart the local MCP server to pair.';
});
