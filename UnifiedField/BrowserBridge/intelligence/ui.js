function parseSseText(buffer, final = false) {
  const events = buffer.split(/\r?\n\r?\n/);
  const remainder = final ? '' : (events.pop() || '');
  let output = '';
  let error = '';
  for (const block of events) {
    const data = block.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data || data === '[DONE]') continue;
    try {
      const packet = JSON.parse(data);
      const delta = packet.choices && packet.choices[0] && packet.choices[0].delta;
      const message = packet.choices && packet.choices[0] && packet.choices[0].message;
      if (delta && typeof delta.content === 'string') output += delta.content;
      else if (message && typeof message.content === 'string') output += message.content;
      if (packet.error && typeof packet.error.message === 'string') error = packet.error.message;
    } catch {
      output += data;
    }
  }
  return { output, error, remainder };
}
function createRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}
export function init(port, boot) {
  const $ = id => document.getElementById(id);
  let activeId = null;
  let sseBuffer = '';
  let output = '';
  let pendingOutput = '';
  let renderScheduled = false;
  let inferenceStarted = 0;
  let clsSessionValue = 0;
  let clsSessionStart = 0;
  let clsLastShift = 0;
  let clsMax = 0;
  let longTasks = 0;
  const supportsPerf = typeof PerformanceObserver !== 'undefined';

  function flushOutput() {
    renderScheduled = false;
    if (!pendingOutput) return;
    output += pendingOutput;
    pendingOutput = '';
    $('result').textContent = output;
    $('result-metrics').textContent = output.length + ' characters';
  }
  function scheduleOutput() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(flushOutput);
  }
  function acceptChunk(data) {
    sseBuffer += data;
    const parsed = parseSseText(sseBuffer);
    sseBuffer = parsed.remainder;
    if (parsed.output) {
      pendingOutput += parsed.output;
      scheduleOutput();
    }
    if (parsed.error) $('request-state').textContent = parsed.error;
  }
  function finishUi(status, detail) {
    const completedId = activeId;
    const parsed = parseSseText(sseBuffer, true);
    sseBuffer = '';
    if (parsed.output) pendingOutput += parsed.output;
    flushOutput();
    if (detail) $('result').textContent = detail;
    $('request-state').textContent = status;
    if (status === 'Completed' && completedId) {
      window.__HF_INTELLIGENCE_CHANNEL__?.postMessage({
        type: 'GENERATION_COMPLETE', id: completedId, at: Date.now()
      });
    }
    if (inferenceStarted) $('inference-value').textContent = Math.round(performance.now() - inferenceStarted) + ' ms';
    $('submit-query').disabled = false;
    $('cancel-query').disabled = true;
    activeId = null;
  }

  if (supportsPerf) {
    try {
      const shifts = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          const startsNewSession = !clsLastShift ||
            entry.startTime - clsLastShift >= 1000 ||
            entry.startTime - clsSessionStart >= 5000;
          if (startsNewSession) {
            clsSessionValue = entry.value;
            clsSessionStart = entry.startTime;
          } else clsSessionValue += entry.value;
          clsLastShift = entry.startTime;
          clsMax = Math.max(clsMax, clsSessionValue);
        }
        $('cls-value').textContent = clsMax.toFixed(3);
      });
      shifts.observe({ type: 'layout-shift', buffered: true });
    } catch {}
    try {
      const tasks = new PerformanceObserver(list => {
        longTasks += list.getEntries().length;
        $('long-task-value').textContent = String(longTasks);
      });
      tasks.observe({ type: 'longtask', buffered: true });
    } catch {}
  }
  $('boot-value').textContent = Math.max(0, Math.round(performance.now() - boot.startedAt)) + ' ms';
  $('cls-value').textContent = supportsPerf ? clsMax.toFixed(3) : 'unsupported';
  $('long-task-value').textContent = supportsPerf ? '0' : 'unsupported';

  port.onmessage = ({ data }) => {
    if (!data || data.id !== activeId) return;
    if (data.t === 'K' && typeof data.v === 'string' && Number.isInteger(data.seq)) {
      acceptChunk(data.v);
      port.postMessage({ t: 'D', id: activeId, seq: data.seq });
    } else if (data.t === 'C') {
      finishUi('Completed');
    } else if (data.t === 'A') {
      finishUi('Cancelled');
    } else if (data.t === 'E') {
      finishUi(data.error || 'Inference failed', data.detail || '');
    }
  };

  window.addEventListener('hf:cross-tab', event => {
    if (event.detail?.type === 'GENERATION_COMPLETE' && event.detail.id !== activeId) {
      $('result-metrics').textContent = 'Another tab completed a generation';
    }
  });
  window.addEventListener('hf:runtime-error', event => {
    $('request-state').textContent = 'Runtime degraded: ' + event.detail.message;
  });
  $('query-form').addEventListener('submit', event => {
    event.preventDefault();
    const content = $('query').value.trim();
    if (!content || activeId) return;
    activeId = createRequestId();
    output = '';
    pendingOutput = '';
    sseBuffer = '';
    renderScheduled = false;
    inferenceStarted = performance.now();
    $('result').textContent = '';
    $('request-state').textContent = 'Running';
    $('result-metrics').textContent = 'Streaming…';
    $('submit-query').disabled = true;
    $('cancel-query').disabled = false;
    $('inference-value').textContent = 'Running';
    port.postMessage({ t: 'S', id: activeId, p: { messages: [{ role: 'user', content }] } });
  });
  $('cancel-query').addEventListener('click', () => {
    if (!activeId) return;
    port.postMessage({ t: 'X', id: activeId });
  });
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    try { port.postMessage({ t: 'BYE' }); } catch {}
    try { port.close(); } catch {}
  }, { once: true });
  window.__HF_INTELLIGENCE_UI_READY__ = true;
  window.dispatchEvent(new Event('hf:ui-ready'));

}
