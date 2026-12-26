import { createGatewayClient } from './gateway-client.mjs';

const TOKEN_KEY = 'gptMasterGatewayToken';

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') return;

  (async () => {
    if (message.type === 'GPT_MASTER_CONNECT') {
      const token = typeof message.token === 'string' ? message.token : '';
      const client = createGatewayClient({ token });
      const health = await client.health();
      const models = await client.models();
      await chrome.storage.session.set({ [TOKEN_KEY]: token });
      return { ok: true, data: { health, models } };
    }

    if (message.type === 'GPT_MASTER_DISCONNECT') {
      await chrome.storage.session.remove(TOKEN_KEY);
      return { ok: true, data: { disconnected: true } };
    }

    if (message.type === 'GPT_MASTER_CHAT') {
      const stored = await chrome.storage.session.get(TOKEN_KEY);
      const token = stored[TOKEN_KEY];
      if (!token) throw new Error('gateway_not_paired');
      const client = createGatewayClient({ token });
      return { ok: true, data: await client.chat(message.request || {}) };
    }

    if (message.type === 'GPT_MASTER_MODELS') {
      const stored = await chrome.storage.session.get(TOKEN_KEY);
      const token = stored[TOKEN_KEY];
      if (!token) throw new Error('gateway_not_paired');
      const client = createGatewayClient({ token });
      return { ok: true, data: await client.models() };
    }

    throw new Error('message_type_not_supported');
  })().then(sendResponse).catch(error => {
    sendResponse({ ok: false, error: String(error && error.message || error).slice(0, 180) });
  });
  return true;
});
