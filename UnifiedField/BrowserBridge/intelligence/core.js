const bootStarted = performance.now();
const runtimeState = document.getElementById('runtime-state');
let worker;
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(() => { runtimeState.textContent = 'Local runtime ready'; })
      .catch(() => { runtimeState.textContent = 'Local runtime ready · cache unavailable'; });
  }
  worker = new SharedWorker('./hub.js', { type: 'module', name: 'heavenzfire-browser-intelligence' });
  worker.port.start();
  window.__HF_INTELLIGENCE_PORT__ = worker.port;
  window.__HF_INTELLIGENCE_BOOT__ = { startedAt: bootStarted, firstFrameAt: 0 };
  requestAnimationFrame(() => {
    window.__HF_INTELLIGENCE_BOOT__.firstFrameAt = performance.now();
    const loadUi = () => import('./ui.js')
      .then(({ init }) => init(worker.port, window.__HF_INTELLIGENCE_BOOT__))
      .catch(error => { runtimeState.textContent = 'UI module failed: ' + String(error.message || error); });
    if ('requestIdleCallback' in window) requestIdleCallback(loadUi, { timeout: 1200 });
    else setTimeout(loadUi, 80);
  });
} catch (error) {
  runtimeState.textContent = 'Local runtime unavailable: ' + String(error.message || error);
}
