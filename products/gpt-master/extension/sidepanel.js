const $ = id => document.getElementById(id);
const state = { connected: false, sending: false };

function status(text) { $('connection-status').textContent = text; }
function addMessage(role, content) {
  const empty = $('messages').querySelector('.empty');
  if (empty) empty.remove();
  const article = document.createElement('article');
  article.className = 'message ' + role;
  const label = document.createElement('span');
  label.className = 'role';
  label.textContent = role.toUpperCase();
  const body = document.createElement('div');
  body.textContent = content;
  article.append(label, body);
  $('messages').append(article);
  $('messages').scrollTop = $('messages').scrollHeight;
}
function setConnected(connected) {
  state.connected = connected;
  $('connect').disabled = connected;
  $('disconnect').disabled = !connected;
  $('refresh-models').disabled = !connected;
  $('model').disabled = !connected;
  $('prompt').disabled = !connected;
  $('send').disabled = !connected;
  status(connected ? 'Authenticated local gateway' : 'Not connected');
}
async function invoke(type, extra = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...extra });
  if (!response || response.ok !== true) throw new Error(response && response.error || 'gateway_request_failed');
  return response.data;
}
function showModels(models) {
  const select = $('model');
  select.replaceChildren();
  for (const item of models) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.id + ' · ' + item.provider;
    select.append(option);
  }
  if (!models.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No local models available';
    select.append(option);
  }
}

$('connect').addEventListener('click', async () => {
  $('connect-error').textContent = '';
  const token = $('token').value.trim();
  $('connect').disabled = true;
  try {
    const data = await invoke('GPT_MASTER_CONNECT', { token });
    showModels(data.models);
    $('token').value = '';
    setConnected(true);
  } catch (error) {
    setConnected(false);
    $('connect-error').textContent = error.message;
    $('connect').disabled = false;
  }
});

$('disconnect').addEventListener('click', async () => {
  try { await invoke('GPT_MASTER_DISCONNECT'); } catch {}
  setConnected(false);
  showModels([]);
  $('messages').replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'empty';
  empty.textContent = 'Disconnected. No page content is collected automatically.';
  $('messages').append(empty);
});

$('refresh-models').addEventListener('click', async () => {
  try { showModels(await invoke('GPT_MASTER_MODELS')); }
  catch (error) { $('chat-status').textContent = error.message; }
});

$('send').addEventListener('click', async () => {
  const prompt = $('prompt').value.trim();
  const model = $('model').value;
  if (!prompt || !model || state.sending) return;
  state.sending = true;
  $('send').disabled = true;
  $('chat-status').textContent = 'Requesting local model…';
  addMessage('user', prompt);
  $('prompt').value = '';
  try {
    const result = await invoke('GPT_MASTER_CHAT', {
      request: { model, messages: [{ role: 'user', content: prompt }] }
    });
    addMessage('assistant', result.content);
    $('chat-status').textContent = result.model;
  } catch (error) {
    addMessage('assistant', 'Request failed: ' + error.message);
    $('chat-status').textContent = 'No provider fallback was attempted.';
  } finally {
    state.sending = false;
    $('send').disabled = !state.connected;
  }
});
