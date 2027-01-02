const state = {
  version: '1.1.0',
  shell: 'ready',
  ui: 'deferred',
  network: 'starting',
  coordinator: 'starting',
  intelligence: 'deferred',
  errors: [],
  metrics: {
    bootStartedAt: performance.now(),
    workerReadyMs: null,
    ttfbMs: null,
    fcpMs: null,
    lcp: null,
    cls: 0,
    longTasks: 0,
    longTaskEvents: [],
    scriptResources: [],
    compilationAttribution: 'Not exposed by page PerformanceObserver; use a Chrome Performance trace for V8 Compile Script / Compile Code.'
  }
};
let port, client, channel;

function publish() {
  window.dispatchEvent(new CustomEvent('hf:readiness', { detail: structuredClone(state) }));
}
function setState(key, value, error) {
  state[key] = value;
  if (error) state.errors.push(String(error.message || error).slice(0, 240));
  publish();
}
function observe() {
  if (!('PerformanceObserver' in window)) return;
  let clsSessionValue = 0;
  let clsSessionStart = 0;
  let clsLastShift = 0;
  const supported = PerformanceObserver.supportedEntryTypes || [];
  const observeType = (type, callback) => {
    if (!supported.includes(type)) return;
    try {
      new PerformanceObserver(list => callback(list.getEntries()))
        .observe({ type, buffered: true });
    } catch {}
  };
  observeType('largest-contentful-paint', entries => {
    const entry = entries.at(-1);
    if (entry) state.metrics.lcp = {
      startTimeMs: Math.round(entry.startTime * 10) / 10,
      size: Number(entry.size) || 0
    };
    publish();
  });
  observeType('layout-shift', entries => {
    for (const entry of entries) {
      if (entry.hadRecentInput) continue;
      const startsNewSession = !clsLastShift ||
        entry.startTime - clsLastShift >= 1000 ||
        entry.startTime - clsSessionStart >= 5000;
      if (startsNewSession) {
        clsSessionValue = entry.value;
        clsSessionStart = entry.startTime;
      } else {
        clsSessionValue += entry.value;
      }
      clsLastShift = entry.startTime;
      state.metrics.cls = Math.max(state.metrics.cls, clsSessionValue);
    }
    publish();
  });
  observeType('longtask', entries => {
    state.metrics.longTasks += entries.length;
    for (const entry of entries) {
      state.metrics.longTaskEvents.push({
        startTimeMs: Math.round(entry.startTime * 10) / 10,
        durationMs: Math.round(entry.duration * 10) / 10
      });
    }
    state.metrics.longTaskEvents = state.metrics.longTaskEvents.slice(-50);
    publish();
  });
  observeType('resource', entries => {
    for (const entry of entries) {
      if (entry.initiatorType !== 'script') continue;
      let url = '[unavailable]';
      try {
        const parsed = new URL(entry.name);
        url = parsed.origin + parsed.pathname;
      } catch {}
      state.metrics.scriptResources.push({
        url,
        durationMs: Math.round(entry.duration * 10) / 10,
        responseStartMs: Math.round(entry.responseStart * 10) / 10,
        transferBytes: Number(entry.transferSize) || 0
      });
    }
    state.metrics.scriptResources = state.metrics.scriptResources.slice(-50);
    publish();
  });
  const navigation = performance.getEntriesByType('navigation')[0];
  if (navigation && navigation.responseStart >= navigation.requestStart) {
    state.metrics.ttfbMs = Math.round((navigation.responseStart - navigation.requestStart) * 10) / 10;
  }
  const fcp = performance.getEntriesByType('paint').find(entry => entry.name === 'first-contentful-paint');
  if (fcp) state.metrics.fcpMs = Math.round(fcp.startTime * 10) / 10;
}
async function network() {
  if (!('serviceWorker' in navigator)) {
    setState('network', 'unsupported');
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register(
      new URL('./service-worker.js', import.meta.url),
      { scope: new URL('./', import.meta.url).pathname }
    );
    setState('network', registration.active ? 'active' : 'registered');
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', () => {
        if (registration.installing?.state === 'activated') setState('network', 'active');
      });
    });
    return registration;
  } catch (error) {
    setState('network', 'degraded', error);
    return null;
  }
}
function coordinator() {
  if (!('SharedWorker' in window)) {
    setState('coordinator', 'unsupported');
    return Promise.reject(Error('SharedWorker unsupported'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        setState('coordinator', 'degraded', 'SharedWorker handshake timeout');
        reject(Error('SharedWorker handshake timeout'));
      }
    }, 8000);
    try {
      const worker = new SharedWorker(
        new URL('./shared-agent.js', import.meta.url),
        { type: 'module', name: 'heavenzfire-browser-agent-v1' }
      );
      port = worker.port;
      port.addEventListener('message', event => {
        if (event.data?.type === 'READY' && !settled) {
          settled = true;
          clearTimeout(timer);
          state.metrics.workerReadyMs = Math.round(performance.now() - state.metrics.bootStartedAt);
          setState('coordinator', 'ready');
          resolve(port);
        }
      });
      port.addEventListener('messageerror', () =>
        setState('coordinator', 'degraded', 'Worker message decode failed'));
      port.start();
    } catch (error) {
      clearTimeout(timer);
      settled = true;
      setState('coordinator', 'degraded', error);
      reject(error);
    }
  });
}
async function ignite() {
  observe();
  publish();
  const [networkResult, workerResult] = await Promise.allSettled([network(), coordinator()]);
  if (networkResult.status === 'rejected') setState('network', 'degraded', networkResult.reason);
  if (workerResult.status === 'rejected') setState('coordinator', 'degraded', workerResult.reason);
  return { state: structuredClone(state), network: networkResult, coordinator: workerResult };
}
async function loadIntelligence() {
  if (client) return client;
  if (!port) throw Error('Shared inference coordinator is unavailable');
  const { createInferenceClient } = await import('./inference-client.js');
  client = createInferenceClient({
    port,
    endpoint: document.querySelector('meta[name="hf-inference-endpoint"]')?.content ||
      'http://127.0.0.1:11820/v1/chat/completions',
    model: document.querySelector('meta[name="hf-inference-model"]')?.content || 'heavenzfire-unified'
  });
  setState('intelligence', 'ready');
  return client;
}
async function startInference(prompt, options = {}) {
  return (await loadIntelligence()).start(prompt, options);
}
async function cancelInference(requestId) {
  (await loadIntelligence()).cancel(requestId);
}
function scheduleUI() {
  return new Promise(resolve => {
    const load = async () => {
      try {
        const { attachUI } = await import('./ui.js');
        attachUI();
        setState('ui', 'ready');
        resolve(true);
      } catch (error) {
        setState('ui', 'degraded', error);
        resolve(false);
      }
    };
    requestAnimationFrame(() => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(load, { timeout: 1000 });
      } else {
        setTimeout(load, 80);
      }
    });
  });
}

observe();
const ready = ignite();
window.HeavenzFire = Object.freeze({
  ready,
  getState: () => structuredClone(state),
  loadIntelligence,
  startInference,
  cancelInference
});
if (typeof BroadcastChannel === 'function') {
  channel = new BroadcastChannel('heavenzfire-browser-intelligence-v1');
  channel.addEventListener('message', event =>
    window.dispatchEvent(new CustomEvent('hf:cross-tab', { detail: event.data })));
}
window.addEventListener('pagehide', () => {
  try { client?.dispose(); port?.postMessage({ type: 'DETACH' }); port?.close(); channel?.close(); } catch {}
});
const uiReady = scheduleUI();
Object.defineProperty(window.HeavenzFire, 'uiReady', { value: uiReady });
