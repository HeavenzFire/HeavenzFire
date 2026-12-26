'use strict';

const $ = id => document.getElementById(id);
const tabId = chrome.devtools.inspectedWindow.tabId;
const state = { resources: [], selectedResource: null, requests: [], workers: null, pageMeta: null, domInspection: null, workspaceFolders: { workspace: null, overrides: null } };


const WORK_BASE = 'http://127.0.0.1:18995';
let workSession = null;
let workHeartbeatTimer = null;
let workPollTimer = null;
let workPendingRequestId = null;
let workTargets = [];
let workBusy = false;

function workStatus(message, tone) {
  $('work-status').textContent = message;
  $('work-status').className = 'status' + (tone ? ' ' + tone : '');
}
async function workApi(method, route, payload) {
  const response = await fetch(WORK_BASE + route, {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : {},
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    throw new Error(String(data.error || ('Local Work bridge HTTP ' + response.status)));
  }
  return data;
}
function inspectedPageMeta(callback) {
  evalPage('({url:location.href,title:document.title})', (error, meta) => {
    if (error) { callback(error); return; }
    let parsed;
    try { parsed = new URL(meta.url); }
    catch { callback(new Error('The inspected page URL is invalid.')); return; }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      callback(new Error('Work is limited to inspected HTTP(S) pages.'));
      return;
    }
    callback(null, { url: parsed.origin + parsed.pathname, title: meta.title || '' });
  });
}
function updateWorkSessionUi() {
  const enabled = !!workSession;
  $('enable-work').disabled = enabled;
  $('disable-work').disabled = !enabled;
  $('work-session-info').textContent = enabled
    ? 'Enabled for tab ' + tabId + ' · ' + workSession.origin + ' · expires after 15 seconds without heartbeat.'
    : 'No active Work session.';
}
async function enableWork() {
  if (workSession) return;
  workStatus('Enabling scoped tab session…');
  inspectedPageMeta(async (error, meta) => {
    if (error) { workStatus(error.message, 'warning'); return; }
    try {
      const result = await workApi('POST', '/api/work/session', {
        tabId, url: meta.url, title: meta.title
      });
      workSession = result.session;
      updateWorkSessionUi();
      workStatus('Work enabled · approval required for every action.', 'good');
      workHeartbeatTimer = setInterval(sendWorkHeartbeat, 5000);
      workPollTimer = setInterval(pollWorkQueue, 900);
      await sendWorkHeartbeat();
      await pollWorkQueue();
    } catch (failure) {
      workStatus('Could not enable Work: ' + failure.message, 'warning');
    }
  });
}
async function sendWorkHeartbeat() {
  if (!workSession) return;
  inspectedPageMeta(async (error, meta) => {
    if (error) { workStatus('Work paused: ' + error.message, 'warning'); return; }
    if (workSession.url !== meta.url) workTargets = [];
    workSession.url = meta.url;
    try {
      await workApi('POST', '/api/work/session/heartbeat', {
        sessionId: workSession.id, tabId, url: meta.url, title: meta.title
      });
    } catch (failure) {
      workStatus('Work session ended: ' + failure.message, 'warning');
      stopWorkLocal();
    }
  });
}
function stopWorkLocal() {
  if (workHeartbeatTimer) clearInterval(workHeartbeatTimer);
  if (workPollTimer) clearInterval(workPollTimer);
  workHeartbeatTimer = null;
  workPollTimer = null;
  workSession = null;
  workPendingRequestId = null;
  workBusy = false;
  $('work-approval').hidden = true;
  updateWorkSessionUi();
}
async function disableWork() {
  if (!workSession) return;
  const sessionId = workSession.id;
  try { await workApi('POST', '/api/work/session/close', { sessionId }); }
  catch (failure) { workStatus('Local close failed; session will expire: ' + failure.message, 'warning'); }
  stopWorkLocal();
  workStatus('Work disabled · pending actions cancelled.', '');
}
function describeWorkAction(action) {
  if (!action) return 'Unknown action';
  if (action.action === 'snapshot') return 'Capture a bounded page snapshot (visible text and interactive element labels).';
  const match = /^hf:(0|[1-9][0-9]{0,2})$/.exec(String(action.selector || ''));
  const target = match ? workTargets[Number(match[1])] : null;
  const label = target && target.label ? '“' + target.label + '”' : 'unlabeled element';
  const reference = (action.selector || 'missing target') + ' · ' + label;
  if (action.action === 'inspect') return 'Inspect ' + reference + '.';
  if (action.action === 'click') return 'Click the non-submit button ' + reference + '.';
  if (action.action === 'fill') return 'Fill ' + reference + ' with this exact text: ' + JSON.stringify(String(action.value || ''));
  if (action.action === 'press') return 'Send key ' + JSON.stringify(action.key) + ' to ' + reference + '.';
  return 'Unsupported action: ' + String(action.action || 'unknown');
}
async function pollWorkQueue() {
  if (!workSession || workBusy) return;
  try {
    const query = '?sessionId=' + encodeURIComponent(workSession.id);
    const pending = await workApi('GET', '/api/work/pending' + query);
    if (pending.request) {
      workPendingRequestId = pending.request.id;
      $('work-approval').hidden = false;
      $('work-approval-summary').textContent = describeWorkAction(pending.request.action);
      workStatus('One action is waiting for your approval.', 'warning');
    } else {
      workPendingRequestId = null;
      $('work-approval').hidden = true;
    }
    const ready = await workApi('GET', '/api/work/next' + query);
    if (ready.request) await executeWorkRequest(ready.request);
  } catch (failure) {
    workStatus('Work bridge unavailable: ' + failure.message, 'warning');
  }
}
async function decideWorkApproval(approved) {
  if (!workSession || !workPendingRequestId) return;
  const requestId = workPendingRequestId;
  $('approve-work').disabled = true;
  $('reject-work').disabled = true;
  try {
    const result = await workApi('POST', '/api/work/approve', {
      sessionId: workSession.id, requestId, approved
    });
    $('work-result').textContent = approved
      ? 'Approved one action. It will execute in this inspected tab.'
      : 'Rejected one action. It will not execute.';
    $('work-approval').hidden = true;
    workPendingRequestId = null;
    workStatus(approved ? 'Action approved · executing…' : 'Action rejected.', approved ? 'good' : '');
  } catch (failure) {
    workStatus('Approval decision failed: ' + failure.message, 'warning');
  } finally {
    $('approve-work').disabled = false;
    $('reject-work').disabled = false;
    await pollWorkQueue();
  }
}
function runApprovedPageAction(action, callback) {
  const runner = function(a) {
    const fail = message => ({ ok: false, error: message });
    if (!a || typeof a !== 'object') return fail('Invalid action payload.');
    if (a.action === 'snapshot') {
      const candidates = Array.from(document.querySelectorAll('button,a[href],input,textarea,select,[role="button"],[tabindex]'))
        .filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !el.disabled && el.getAttribute('aria-hidden') !== 'true';
        }).slice(0, 300);
      window.__HF_WORK_TARGETS__ = candidates;
      const interactiveElements = candidates.map((el, index) => {
        const r = el.getBoundingClientRect();
        const type = String(el.type || '').toLowerCase();
        return {
          target: 'hf:' + index,
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || '',
          type: type === 'password' ? '[redacted]' : type,
          label: String(el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('placeholder') || '').trim().slice(0, 180),
          disabled: !!el.disabled,
          rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
        };
      });
      return {
        ok: true,
        page: { url: location.origin + location.pathname, title: document.title, readyState: document.readyState },
        viewport: { width: innerWidth, height: innerHeight },
        text: String(document.body ? document.body.innerText : '').slice(0, 12000),
        interactiveElements
      };
    }
    const match = /^hf:(0|[1-9][0-9]{0,2})$/.exec(String(a.selector || ''));
    if (!match) return fail('Target must be a numbered hf:N element from the latest snapshot.');
    const index = Number(match[1]);
    const targets = window.__HF_WORK_TARGETS__;
    const el = Array.isArray(targets) ? targets[index] : null;
    if (!el || !el.isConnected) return fail('Target is stale; capture a fresh snapshot.');
    if (a.action === 'inspect') {
      const r = el.getBoundingClientRect();
      return { ok: true, target: 'hf:' + index, tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', label: String(el.getAttribute('aria-label') || el.innerText || el.textContent || '').trim().slice(0, 500), disabled: !!el.disabled, rect: { x:r.x, y:r.y, width:r.width, height:r.height } };
    }
    if (a.action === 'click') {
      const tag = el.tagName.toLowerCase();
      const type = String(el.type || '').toLowerCase();
      const label = String(el.getAttribute('aria-label') || el.innerText || el.textContent || '').trim().slice(0, 240);
      if (tag !== 'button' || type !== 'button') return fail('Only explicit non-submit button elements can be clicked.');
      if (!label) return fail('Button must have a visible label before it can be considered.');
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return fail('Target is disabled.');
      if (el.closest('form')) return fail('Buttons inside forms are blocked to prevent form submission.');
      if (/(send|submit|publish|post|buy|purchase|checkout|pay|delete|remove|transfer|message)/i.test(label)) return fail('This action label is blocked by the local safety boundary.');
      el.click();
      return { ok: true, clicked: 'hf:' + index, label };
    }
    if (a.action === 'fill') {
      const tag = el.tagName.toLowerCase();
      const type = String(el.type || 'text').toLowerCase();
      const sensitive = /(password|email|secret|token|auth|credential|otp|one.time|credit|card|ssn|username|login|account|phone|tel|address)/i.test(
        [el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('aria-label'), el.getAttribute('placeholder')].join(' ')
      );
      if (sensitive || el.disabled || el.readOnly || (tag !== 'textarea' && !(tag === 'input' && ['text','search'].includes(type)))) return fail('Only enabled, non-sensitive text inputs can be filled.');
      if (typeof a.value !== 'string' || a.value.length > 2000) return fail('Text value is invalid or exceeds the 2,000-character limit.');
      const setter = tag === 'textarea' ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, a.value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, filled: 'hf:' + index, characters: a.value.length };
    }
    if (a.action === 'press') {
      const keys = new Set(['Escape','Tab','ArrowUp','ArrowDown','Backspace','Delete','Control+A','Meta+A']);
      if (!keys.has(a.key)) return fail('Key is not allowlisted.');
      const key = a.key.endsWith('+A') ? 'a' : a.key;
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: a.key === 'Control+A', metaKey: a.key === 'Meta+A' });
      el.dispatchEvent(event);
      el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, ctrlKey: a.key === 'Control+A', metaKey: a.key === 'Meta+A' }));
      return { ok: true, pressed: a.key, target: 'hf:' + index };
    }
    return fail('Action is not implemented in the inspected tab.');
  };
  const expression = '(' + runner.toString() + ')(' + JSON.stringify(action) + ')';
  evalPage(expression, (error, result) => {
    if (error) callback({ ok: false, error: error.message });
    else callback(result && typeof result === 'object' ? result : { ok: false, error: 'Page action returned no structured result.' });
  });
}
async function executeWorkRequest(request) {
  if (!workSession || workBusy) return;
  workBusy = true;
  $('work-approval').hidden = true;
  workStatus('Executing approved ' + request.action.action + ' action…', 'good');
  runApprovedPageAction(request.action, async result => {
    if (request.action.action === 'snapshot' && result.ok === true) {
      workTargets = Array.isArray(result.interactiveElements) ? result.interactiveElements : [];
    }
    try {
      await workApi('POST', '/api/work/result', {
        sessionId: workSession.id,
        requestId: request.id,
        ok: result.ok === true,
        result: result.ok === true ? result : null,
        error: result.ok === true ? undefined : String(result.error || 'Page action failed.')
      });
      $('work-result').textContent = JSON.stringify(result, null, 2);
      workStatus(result.ok ? 'Approved action completed.' : 'Approved action failed safely.', result.ok ? 'good' : 'warning');
    } catch (failure) {
      $('work-result').textContent = 'Could not record the action result: ' + failure.message;
      workStatus('Result recording failed; inspect the local event ledger.', 'warning');
    } finally {
      workBusy = false;
    }
  });
}

function setStatus(message) { $('status-line').textContent = message; }
function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname + (url.search ? '?[query redacted]' : '');
  } catch { return '[invalid URL]'; }
}
function evalPage(expression, callback) {
  chrome.devtools.inspectedWindow.eval(expression, (result, exceptionInfo) => {
    if (exceptionInfo && exceptionInfo.isException) {
      callback(new Error(exceptionInfo.description || 'Page evaluation failed.'));
      return;
    }
    callback(null, result);
  });
}
function showTab(name) {
  document.querySelectorAll('.tab').forEach(button =>
    button.classList.toggle('active', button.dataset.tab === name));
  document.querySelectorAll('.view').forEach(view =>
    view.classList.toggle('active', view.id === 'view-' + name));
}
document.querySelectorAll('.tab').forEach(button =>
  button.addEventListener('click', () => showTab(button.dataset.tab)));

function refreshRuntime() {
  $('runtime-status').textContent = 'Checking extension service worker…';
  $('runtime-status').className = 'status';
  chrome.runtime.sendMessage({ type: 'HF_DEVTOOLS_RUNTIME_STATUS' }, response => {
    if (chrome.runtime.lastError || !response || !response.ok) {
      const error = chrome.runtime.lastError && chrome.runtime.lastError.message || response && response.error || 'No response from extension service worker.';
      $('runtime-status').textContent = 'Service worker unavailable';
      $('runtime-status').className = 'status warning';
      $('runtime-output').textContent = error;
      return;
    }
    $('runtime-status').textContent = 'Service worker responding · v' + response.data.version;
    $('runtime-status').className = 'status good';
    $('runtime-output').textContent = JSON.stringify(response.data, null, 2);
  });
}

function refreshOverview() {
  refreshRuntime();
  evalPage('({url:location.href,title:document.title,readyState:document.readyState})', (error, info) => {
    if (error) { $('page-meta').textContent = error.message; return; }
    state.pageMeta = info;
    $('page-meta').textContent = (info.title || '(untitled)') + ' · ' + safeUrl(info.url);
  });
  chrome.devtools.inspectedWindow.getResources(resources => {
    state.resources = resources || [];
    $('resource-count').textContent = String(state.resources.length);
    renderResources();
  });
  chrome.runtime.sendMessage({ type: 'HF_DEVTOOLS_BRIDGE_HEALTH' }, response => {
    if (chrome.runtime.lastError || !response || !response.data || !response.data.snapshotBridge || !response.data.snapshotBridge.reachable) {
      $('bridge-status').textContent = 'Snapshot bridge offline';
      $('bridge-status').className = 'status warning';
      return;
    }
    const snapshotHealth = response.data.snapshotBridge.data || {};
    const browserOnline = !!(response.data.browserBridge && response.data.browserBridge.reachable);
    $('bridge-status').textContent = (browserOnline ? 'Browser + snapshot bridges online' : 'Snapshot bridge online') + ' · ' + (snapshotHealth.service || '127.0.0.1:18995');
    $('bridge-status').className = 'status good';
  });
}
function inspectSelector() {
  const selector = $('selector').value.trim() || 'body';
  const expression = '(() => { const e = document.querySelector(' +
    JSON.stringify(selector) + '); if (!e) return {found:false,selector:' +
    JSON.stringify(selector) + '}; const r=e.getBoundingClientRect(); return {' +
    'found:true,tag:e.tagName,id:e.id,classes:Array.from(e.classList),' +
    'text:(e.innerText||e.textContent||"").slice(0,1200),' +
    'attributes:Array.from(e.attributes).reduce((o,a)=>(o[a.name]=a.value,o),{}),' +
    'rect:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)},' +
    'children:Array.from(e.children).slice(0,80).map(c=>({tag:c.tagName,id:c.id,classes:Array.from(c.classList)}))' +
    '}; })()';
  evalPage(expression, (error, result) => {
    if (!error) state.domInspection = { selector, ...result };
    $('elements-output').textContent = error ? error.message : JSON.stringify(result, null, 2);
    setStatus(error ? 'Element inspection failed.' : 'DOM inspection completed; no page state changed.');
  });
}
function renderResources() {
  const list = $('resource-list');
  list.textContent = '';
  if (!state.resources.length) { list.textContent = 'No page resources reported.'; return; }
  state.resources.forEach((resource, index) => {
    const button = document.createElement('button');
    button.className = 'resource-item';
    button.type = 'button';
    button.textContent = safeUrl(resource.url);
    const small = document.createElement('small');
    small.textContent = resource.type || 'resource';
    button.appendChild(small);
    button.addEventListener('click', () => loadResource(index, button));
    list.appendChild(button);
  });
}
function loadResource(index, button) {
  const resource = state.resources[index];
  if (!resource) return;
  state.selectedResource = resource;
  document.querySelectorAll('.resource-item').forEach(item => item.classList.remove('selected'));
  button.classList.add('selected');
  $('source-label').textContent = safeUrl(resource.url) + ' · ' + (resource.type || 'resource');
  $('source-content').value = 'Loading source…';
  $('open-source').disabled = false;
  $('apply-source').disabled = true;
  resource.getContent((content, encoding) => {
    if (typeof content !== 'string') {
      $('source-content').value = 'Chrome did not return source content for this resource.';
      setStatus('Source content unavailable.');
      return;
    }
    $('source-content').value = content;
    $('apply-source').disabled = false;
    setStatus('Loaded ' + content.length + ' source characters (' + (encoding || 'text') + ').');
  });
}
function renderRequests() {
  $('request-count').textContent = String(state.requests.length);
  const list = $('network-list');
  list.textContent = '';
  if (!state.requests.length) { list.textContent = 'No requests observed yet.'; return; }
  state.requests.slice().reverse().forEach(item => {
    const row = document.createElement('div');
    row.className = 'request-item';
    row.textContent = item.method + '  ' + item.status + '  ' + item.url;
    const small = document.createElement('small');
    small.textContent = item.type + ' · ' + item.durationMs + ' ms';
    row.appendChild(small);
    list.appendChild(row);
  });
}
chrome.devtools.network.onRequestFinished.addListener(request => {
  state.requests.push({
    method: request.request.method || 'GET',
    status: request.response.status,
    url: safeUrl(request.request.url),
    type: request.response.content && request.response.content.mimeType || 'unknown',
    durationMs: Math.round((request.time || 0) * 1000)
  });
  if (state.requests.length > 150) state.requests.shift();
  renderRequests();
});
function refreshWorkers() {
  $('workers-output').textContent = 'Inspecting registrations…';
  chrome.runtime.sendMessage({ type: 'HF_DEVTOOLS_SERVICE_WORKERS', tabId }, response => {
    if (chrome.runtime.lastError) {
      $('workers-output').textContent = chrome.runtime.lastError.message;
      return;
    }
    if (!response || !response.ok) {
      $('workers-output').textContent =
        (response && response.error || 'Could not inspect service workers.') +
        '\n\nClick the HeavenzFire extension action on this tab once, then retry. ' +
        'Chrome grants activeTab access through a user gesture.';
      return;
    }
    state.workers = response.data;
    const registrations = response.data.registrations || [];
    $('worker-count').textContent = String(registrations.length);
    $('workers-output').textContent = JSON.stringify(response.data, null, 2);
    setStatus('Read ' + registrations.length + ' page service-worker registrations.');
  });
}
async function readSelectedFiles(kind, fileList) {
  const selected = Array.from(fileList || []);
  const rootName = selected[0] && selected[0].webkitRelativePath
    ? selected[0].webkitRelativePath.split('/')[0] : kind;
  const files = [];
  let totalBytes = 0;
  let truncated = false;
  const allowed = /\.(?:js|mjs|cjs|ts|tsx|jsx|css|html?|json|md|txt|ps1|py|sh|yml|yaml|toml|xml|svg)$/i;
  for (const file of selected) {
    const relativePath = String(file.webkitRelativePath || file.name).replace(/^.*?\//, '');
    if (!allowed.test(file.name)) continue;
    if (files.length >= 30 || file.size > 100000 || totalBytes + file.size > 300000) {
      truncated = true;
      continue;
    }
    const content = await file.text();
    files.push({ path: relativePath, size: file.size, content });
    totalBytes += file.size;
  }
  state.workspaceFolders[kind] = {
    name: rootName,
    fileCount: files.length,
    totalBytes,
    truncated: truncated || selected.length > files.length,
    files
  };
  renderFolderStatus();
}

function renderFolderStatus() {
  const describe = (label, folder) => folder
    ? label + ': ' + folder.name + ' · ' + folder.fileCount + ' files · ' + folder.totalBytes + ' bytes' + (folder.truncated ? ' · bounded/truncated' : '')
    : label + ': not selected';
  $('folder-status').textContent = [
    describe('Workspace', state.workspaceFolders.workspace),
    describe('Overrides', state.workspaceFolders.overrides)
  ].join(' | ');
}

function chooseFolder(kind) {
  const input = $(kind === 'workspace' ? 'workspace-files' : 'overrides-files');
  input.value = '';
  input.click();
}

function shareSnapshot(includeSource) {
  if (includeSource && !state.selectedResource) {
    $('share-status').textContent = 'Select and load a source resource first.';
    return;
  }
  const hasFolders = !!(state.workspaceFolders.workspace || state.workspaceFolders.overrides);
  if ((includeSource || hasFolders) && !window.confirm(
    'Share the selected inspection data' +
    (includeSource ? ', selected source code' : '') +
    (hasFolders ? ', and files from the Workspace/Overrides folders you selected' : '') +
    ' with the local HeavenzFire assistant on this computer? Review for credentials or private data first.'
  )) return;
  const snapshot = {
    schema: 'heavenzfire.devtools-snapshot.v1',
    capturedAt: new Date().toISOString(),
    page: state.pageMeta ? {
      url: safeUrl(state.pageMeta.url),
      title: state.pageMeta.title,
      readyState: state.pageMeta.readyState
    } : null,
    dom: state.domInspection,
    resources: state.resources.slice(0, 100).map(resource => ({
      url: safeUrl(resource.url), type: resource.type || 'unknown'
    })),
    requests: state.requests.slice(-150),
    serviceWorkers: state.workers ? {
      supported: state.workers.supported,
      controller: state.workers.controller ? {
        scriptURL: safeUrl(state.workers.controller.scriptURL),
        state: state.workers.controller.state
      } : null,
      registrations: (state.workers.registrations || []).map(registration => ({
        scope: safeUrl(registration.scope),
        updateViaCache: registration.updateViaCache,
        installing: registration.installing ? {
          scriptURL: safeUrl(registration.installing.scriptURL), state: registration.installing.state
        } : null,
        waiting: registration.waiting ? {
          scriptURL: safeUrl(registration.waiting.scriptURL), state: registration.waiting.state
        } : null,
        active: registration.active ? {
          scriptURL: safeUrl(registration.active.scriptURL), state: registration.active.state
        } : null
      }))
    } : null,
    workspace: {
      status: state.workspaceFolders.workspace ? 'folder-selected' : 'not-selected',
      note: 'Folder contents are user-selected and read-only; native Chrome workspace mapping settings are not exposed.',
      folder: state.workspaceFolders.workspace
    },
    overrides: {
      status: state.workspaceFolders.overrides ? 'folder-selected' : 'not-selected',
      note: 'Folder contents are user-selected and read-only; native Chrome Local Overrides settings are not exposed.',
      folder: state.workspaceFolders.overrides
    },
    source: includeSource ? {
      url: safeUrl(state.selectedResource.url),
      type: state.selectedResource.type || 'unknown',
      content: $('source-content').value
    } : null
  };
  $('share-status').textContent = 'Sending an explicitly selected inspection snapshot to 127.0.0.1…';
  chrome.runtime.sendMessage({ type: 'HF_DEVTOOLS_PUBLISH_SNAPSHOT', snapshot }, response => {
    if (chrome.runtime.lastError) {
      $('share-status').textContent = 'Local share failed: ' + chrome.runtime.lastError.message;
      return;
    }
    if (!response || !response.ok) {
      $('share-status').textContent = 'Local share failed: ' + (response && response.error || 'No response.');
      return;
    }
    $('share-status').textContent = 'Stored locally. SHA-256: ' + response.digest +
      ' · ' + response.bytes + ' bytes. The assistant can now read the local snapshot.';
    setStatus('Inspection snapshot saved to the local HeavenzFire bridge.');
  });
}
$('enable-work').addEventListener('click', enableWork);
$('disable-work').addEventListener('click', disableWork);
$('approve-work').addEventListener('click', () => decideWorkApproval(true));
$('reject-work').addEventListener('click', () => decideWorkApproval(false));
updateWorkSessionUi();
$('inspect-selector').addEventListener('click', inspectSelector);
$('refresh-sources').addEventListener('click', refreshOverview);
$('refresh-runtime').addEventListener('click', refreshRuntime);
$('refresh-workers').addEventListener('click', refreshWorkers);
$('clear-network').addEventListener('click', () => { state.requests = []; renderRequests(); });
$('share-snapshot').addEventListener('click', () => shareSnapshot(false));
$('share-source').addEventListener('click', () => shareSnapshot(true));
$('choose-workspace').addEventListener('click', () => chooseFolder('workspace'));
$('choose-overrides').addEventListener('click', () => chooseFolder('overrides'));
$('workspace-files').addEventListener('change', event => readSelectedFiles('workspace', event.target.files));
$('overrides-files').addEventListener('change', event => readSelectedFiles('overrides', event.target.files));
$('clear-folders').addEventListener('click', () => {
  state.workspaceFolders = { workspace: null, overrides: null };
  renderFolderStatus();
});
renderFolderStatus();
$('open-source').addEventListener('click', () => {
  if (state.selectedResource) {
    chrome.devtools.panels.openResource(state.selectedResource.url, 0);
  }
});
$('apply-source').addEventListener('click', () => {
  const resource = state.selectedResource;
  if (!resource) return;
  resource.setContent($('source-content').value, true, error => {
    if (error) {
      setStatus('DevTools rejected the resource edit: ' + error);
      return;
    }
    setStatus('Live resource content applied. Configure Local Overrides for persistence across reloads.');
  });
});

refreshOverview();
setTimeout(refreshWorkers, 250);