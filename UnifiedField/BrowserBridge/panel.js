'use strict';

const $ = id => document.getElementById(id);
const tabId = chrome.devtools.inspectedWindow.tabId;
const state = { resources: [], selectedResource: null, requests: [], workers: null, pageMeta: null, domInspection: null, workspaceFolders: { workspace: null, overrides: null } };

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
function startPagePerformanceObserver() {
  const key = '__HF_BROWSER_PERFORMANCE__';
  if (window[key]) return { started: true, alreadyRunning: true };
  const state = {
    startedAt: performance.now(), cls: 0, currentShiftWindow: 0,
    shiftWindowStart: 0, lastShiftTime: 0, longTasks: [], scripts: [],
    lcp: null, observers: []
  };
  const supported = PerformanceObserver.supportedEntryTypes || [];
  function observe(type, callback) {
    if (!supported.includes(type)) return;
    try {
      const observer = new PerformanceObserver(list => callback(list.getEntries()));
      observer.observe({ type, buffered: true });
      state.observers.push(observer);
    } catch {}
  }
  function redact(value) {
    try {
      const url = new URL(value);
      return url.origin + url.pathname + (url.search ? '?[query redacted]' : '');
    } catch { return '[unavailable]'; }
  }
  observe('layout-shift', entries => {
    for (const entry of entries) {
      if (entry.hadRecentInput) continue;
      const time = entry.startTime;
      if (time - state.lastShiftTime > 1000 || time - state.shiftWindowStart > 5000) {
        state.currentShiftWindow = entry.value;
        state.shiftWindowStart = time;
      } else {
        state.currentShiftWindow += entry.value;
      }
      state.lastShiftTime = time;
      state.cls = Math.max(state.cls, state.currentShiftWindow);
    }
  });
  observe('longtask', entries => {
    for (const entry of entries) {
      state.longTasks.push({
        startTime: Math.round(entry.startTime * 10) / 10,
        durationMs: Math.round(entry.duration * 10) / 10,
        name: String(entry.name || 'unknown').slice(0, 80)
      });
    }
    state.longTasks = state.longTasks.slice(-100);
  });
  observe('resource', entries => {
    for (const entry of entries) {
      if (entry.initiatorType !== 'script') continue;
      state.scripts.push({
        url: redact(entry.name),
        durationMs: Math.round(entry.duration * 10) / 10,
        responseStartMs: Math.round(entry.responseStart * 10) / 10,
        transferBytes: Number(entry.transferSize) || 0
      });
    }
    state.scripts = state.scripts.slice(-100);
  });
  observe('largest-contentful-paint', entries => {
    for (const entry of entries) state.lcp = {
      startTimeMs: Math.round(entry.startTime * 10) / 10,
      size: Number(entry.size) || 0
    };
  });
  window[key] = state;
  return { started: true, startedAt: state.startedAt, supportedEntryTypes: supported.filter(type =>
    ['layout-shift', 'longtask', 'resource', 'largest-contentful-paint'].includes(type)) };
}
function readPagePerformanceObserver() {
  const state = window.__HF_BROWSER_PERFORMANCE__;
  if (!state) return { started: false, error: 'Start a performance capture first.' };
  const navigation = performance.getEntriesByType('navigation')[0];
  const paint = performance.getEntriesByType('paint');
  const fcp = paint.find(entry => entry.name === 'first-contentful-paint');
  return {
    started: true,
    elapsedMs: Math.round((performance.now() - state.startedAt) * 10) / 10,
    cls: Math.round(state.cls * 10000) / 10000,
    longTaskCount: state.longTasks.length,
    longTasks: state.longTasks,
    scriptResources: state.scripts.slice().sort((a, b) => b.durationMs - a.durationMs).slice(0, 30),
    fcpMs: fcp ? Math.round(fcp.startTime * 10) / 10 : null,
    lcp: state.lcp,
    navigation: navigation ? {
      ttfbMs: Math.max(0, Math.round((navigation.responseStart - navigation.requestStart) * 10) / 10),
      domInteractiveMs: Math.round(navigation.domInteractive * 10) / 10,
      domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd * 10) / 10,
      loadEventMs: Math.round(navigation.loadEventEnd * 10) / 10
    } : null,
    compilationAttribution: 'not exposed by page PerformanceObserver; inspect V8 Compile Script / Compile Code in a Chrome Performance trace'
  };
}
function startPerformanceCapture() {
  evalPage('(' + startPagePerformanceObserver.toString() + ')()', (error, result) => {
    $('performance-output').textContent = error ? error.message : JSON.stringify(result, null, 2);
    setStatus(error ? 'Target performance capture could not start.' : 'Target performance capture started; collect a representative interaction, then read metrics.');
  });
}
function readPerformanceCapture() {
  evalPage('(' + readPagePerformanceObserver.toString() + ')()', (error, result) => {
    $('performance-output').textContent = error ? error.message : JSON.stringify(result, null, 2);
    setStatus(error ? 'Target performance metrics unavailable.' : 'Target performance metrics read; script compilation attribution remains a DevTools trace task.');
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
$('start-performance').addEventListener('click', startPerformanceCapture);
$('read-performance').addEventListener('click', readPerformanceCapture);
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