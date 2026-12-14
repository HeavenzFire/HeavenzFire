import { makeEnvelope } from '../sophia-lilith-lovelace/src/protocol.mjs';

const transcript = document.querySelector('#transcript');
const route = document.querySelector('#route');
const state = document.querySelector('#sophia-state');
const form = document.querySelector('#composer');
const prompt = document.querySelector('#prompt');
const model = document.querySelector('#model');
const sendButton = document.querySelector('#send');
const cancelButton = document.querySelector('#cancel');
const sessionId = crypto.randomUUID();
const port = chrome.runtime.connect({ name: 'heavenzfire.sophia.panel.v1' });
let ready = false;
let activeRequest = null;
let currentAssistant = null;

function addMessage(kind, text) {
  const item = document.createElement('li');
  item.className = kind;
  item.textContent = text;
  transcript.append(item);
  transcript.scrollTop = transcript.scrollHeight;
  return item;
}
function send(type, payload = {}, id = crypto.randomUUID()) {
  port.postMessage(makeEnvelope({
    id, type, source: 'sidepanel',
    target: 'service-worker', sessionId, payload
  }));
}

port.onMessage.addListener(message => {
  if (message.type === 'HELLO_ACK') {
    ready = true;
    sendButton.disabled = false;
    state.textContent = 'READY';
    route.textContent = 'Handshake complete · local-only route · ledger enabled';
  } else if (message.type === 'CHAT_DELTA') {
    if (message.payload.requestId !== activeRequest) return;
    if (!currentAssistant) currentAssistant = addMessage('assistant', 'Sophia: ');
    currentAssistant.textContent += message.payload.text;
  } else if (message.type === 'CHAT_DONE') {
    if (message.payload.requestId !== activeRequest) return;
    state.textContent = 'READY';
    activeRequest = null;
    currentAssistant = null;
    cancelButton.disabled = true;
  } else if (message.type === 'CHAT_ERROR') {
    addMessage('error', 'Service: ' + (message.payload.message || message.payload.code || 'Unknown error'));
    state.textContent = 'ERROR';
    activeRequest = null;
    currentAssistant = null;
    cancelButton.disabled = true;
  }
});
port.onDisconnect.addListener(() => {
  ready = false;
  sendButton.disabled = true;
  state.textContent = 'OFFLINE';
  route.textContent = 'Service worker disconnected. Reopen the side panel to reconnect.';
});

send('HELLO', { protocol: 'heavenzfire.sophia.bus.v1' });

form.addEventListener('submit', event => {
  event.preventDefault();
  if (!ready || activeRequest) return;
  const text = prompt.value.trim();
  const modelName = model.value.trim();
  if (!text || !modelName) return;
  addMessage('user', 'You: ' + text);
  activeRequest = crypto.randomUUID();
  currentAssistant = null;
  state.textContent = 'THINKING';
  cancelButton.disabled = false;
  send('CHAT_SEND', { text, model: modelName }, activeRequest);
  prompt.value = '';
});
cancelButton.addEventListener('click', () => {
  if (!activeRequest) return;
  send('CANCEL', { requestId: activeRequest });
  state.textContent = 'CANCELLING';
});
