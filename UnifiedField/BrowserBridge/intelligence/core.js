const bootStarted = performance.now();
const runtimeState = document.getElementById('runtime-state');
const boot = { startedAt: bootStarted, firstFrameAt: 0 };
const metrics = { cls: 0, longTasks: 0, lcp: null };
let clsSessionValue = 0;
let clsSessionStart = 0;
let clsLastShift = 0;
function publishMetrics() {
  window.dispatchEvent(new CustomEvent('hf:metrics', { detail: { ...metrics } }));
}
if ('PerformanceObserver' in window) {
  const supported = PerformanceObserver.supportedEntryTypes || [];
  if (supported.includes('layout-shift')) {
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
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
          metrics.cls = Math.max(metrics.cls, clsSessionValue);
        }
        publishMetrics();
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
  }
  if (supported.includes('longtask')) {
    try {
      new PerformanceObserver(list => {
        metrics.longTasks += list.getEntries().length;
        publishMetrics();
      }).observe({ type: 'longtask', buffered: true });
    } catch {}
  }
  if (supported.includes('largest-contentful-paint')) {
    try {
      new PerformanceObserver(list => {
        const last = list.getEntries().at(-1);
        if (last) {
          metrics.lcp = last.startTime;
          publishMetrics();
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}
  }
}
window.__HF_INTELLIGENCE_METRICS__ = metrics;
let worker;
let channel;
let networkState = 'starting';
let workerState = 'starting';

function updateStatus() {
  runtimeState.textContent = 'Network ' + networkState + ' · Coordinator ' + workerState;
}

function loadUi(port) {
  requestAnimationFrame(() => {
    boot.firstFrameAt = performance.now();
    const load = () => import('./ui.js')
      .then(({ init }) => init(port, boot))
      .catch(error => { runtimeState.textContent = 'UI module failed: ' + String(error.message || error); });
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 1200 });
    else setTimeout(load, 80);
  });
}

window.__HF_INTELLIGENCE_BOOT__ = boot;
if (typeof BroadcastChannel === 'function') {
  channel = new BroadcastChannel('heavenzfire-browser-intelligence');
  channel.addEventListener('message', event => {
    window.dispatchEvent(new CustomEvent('hf:cross-tab', { detail: event.data }));
  });
  window.__HF_INTELLIGENCE_CHANNEL__ = channel;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { scope: './' })
    .then(registration => {
      networkState = registration.active ? 'active' : 'registered';
      updateStatus();
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', () => {
          if (registration.installing?.state === 'activated') {
            networkState = 'active';
            updateStatus();
          }
        });
      });
    })
    .catch(error => {
      networkState = 'degraded';
      updateStatus();
      window.dispatchEvent(new CustomEvent('hf:runtime-error', {
        detail: { plane: 'service-worker', message: String(error.message || error) }
      }));
    });
} else {
  networkState = 'unsupported';
  updateStatus();
}

try {
  if (!('SharedWorker' in window)) throw new Error('SharedWorker is not supported by this browser.');
  worker = new SharedWorker('./hub.js', { type: 'module', name: 'heavenzfire-browser-intelligence-v1' });
  const port = worker.port;
  window.__HF_INTELLIGENCE_PORT__ = port;
  let settled = false;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('SharedWorker readiness handshake timed out.'));
    }, 8000);
    const onMessage = event => {
      if (event.data?.t !== 'R') return;
      if (event.data.protocol !== 1) {
        settled = true;
        clearTimeout(timer);
        port.removeEventListener('message', onMessage);
        reject(new Error('SharedWorker protocol version mismatch.'));
        return;
      }
      settled = true;
      clearTimeout(timer);
      port.removeEventListener('message', onMessage);
      resolve();
    };
    port.addEventListener('message', onMessage);
  });
  port.start();
  ready.then(() => {
    workerState = 'ready';
    updateStatus();
    loadUi(port);
  }).catch(error => {
    workerState = 'degraded';
    updateStatus();
    window.dispatchEvent(new CustomEvent('hf:runtime-error', {
      detail: { plane: 'shared-worker', message: String(error.message || error) }
    }));
    loadUi(port);
  });
  window.addEventListener('pagehide', () => {
    try { port.postMessage({ t: 'BYE' }); port.close(); } catch {}
    try { channel?.close(); } catch {}
  }, { once: true });
} catch (error) {
  workerState = 'unsupported';
  updateStatus();
  window.dispatchEvent(new CustomEvent('hf:runtime-error', {
    detail: { plane: 'shared-worker', message: String(error.message || error) }
  }));
}
